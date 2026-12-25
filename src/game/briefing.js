// THE BRIEFING. A short film, cut together from a seed: who comes in, what he does, how the target is shown, where that is in
// the room, and how it is shot. Everyone in a party who passes the same seed sees the same film.
//
//   playBriefing({ ctx, seed, targetKind, onDone }) -> { update(t, dt, camera), skip(), client, display, vague, length }
//     The room is built on first use and kept as ctx.bunker. onDone is called once, on white daylight, after which the room is hidden.
//
// Grammar: a wide that sets the room, the door and the entrance, a cut away while he crosses, medium shots and hands, over his
// shoulder to the picture, the target, his face again, a last look, the door. Cameras stay on one side of the line he looks along.
import * as THREE from 'three';
import { rng } from '../kit.js';
import { PEOPLE } from '../people.js';
import { buildBunker } from './bunker.js';
import { Actor } from './room.js';
import { STORY } from './story.js';

let CLIENTS = null, CAST = null, asked = false;
// The entrances come in on their own: if they cannot be loaded, the client simply walks in.
let planEntrance = () => null, ready = () => false;
import('./entrances.js').then((m) => { planEntrance = m.planEntrance; ready = m.ready; }).catch((e) => { console.error(e); ready = () => true; });
import('./clients.js').then((m) => { CAST = m; CLIENTS = m.CLIENTS; }).catch((e) => { console.error(e); }).finally(() => { asked = true; });

const PI = Math.PI, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => { k = clamp(k); return k * k * k * (k * (k * 6 - 15) + 10); };       // camera moves: no visible start or stop
const glide = (k) => { k = clamp(k); return lerp(k, k * k * (3 - 2 * k), .7); };          // moves that are already under way at the cut
const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const HEAD = ['head', 'neck'], HANDS = [['rHand', 'rightHand', 'handR'], ['lHand', 'leftHand', 'handL']];
const PUSHED = /^slidePhoto/, OWN_TURN = /^(turnAway|away|turnBack)$/, ON_CHAIR = /^sit$|^seated$|Seated$|^standUp$/;
const actors = new WeakMap(); // room -> Map(client id -> Actor), so a client is only built once

// ───────────────────────── walking through the room ─────────────────────────
/** Way round the table between two marks. */
function route(a, b) {
  const side = (p) => (p.z > 2.4 ? 'D' : p.x < -1.95 ? 'L' : p.x > 1.95 ? 'R' : p.z < -1.2 ? 'B' : 'F'), A = side(a), B = side(b), P = [[a.x, a.z]];
  if (A === 'D') { P.push([-1.58, 3.7], [-2.20, 2.0]); if (B !== 'L' || b.z < 0) P.push([-2.52, .55]); if (B === 'B' || B === 'R') P.push([-2.42, -1.25]); if (B === 'R') P.push([-1.6, -1.80], [1.5, -1.80]); }
  else if (A !== B) {
    if (A === 'L' && a.z > -.9) P.push([-2.45, -1.25]); if (A === 'R') P.push([2.40, -1.55]);
    if ((A === 'L' && B === 'R') || (A === 'R' && B === 'L')) P.push([0, -1.85]);
    if (B === 'L' && b.z > -.9) P.push([-2.45, -1.25]); if (B === 'R') P.push([2.40, -1.55]);
  } else if (A === 'L' && Math.abs(a.z - b.z) > 1) P.push([-2.50, (a.z + b.z) / 2]);
  P.push([b.x, b.z]); const out = P.filter((p, i) => i === 0 || Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > .25 || i === P.length - 1);
  const C = new THREE.CatmullRomCurve3(out.map((p) => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal'); C.arcLengthDivisions = 160; return C;
}
/** Distance covered after s seconds of a walk of `len` metres in T seconds, with a soft start and stop. Returns [metres, metres per second]. */
function pace(s, len, T) {
  const up = Math.min(.5, T * .25), dn = Math.min(.65, T * .3), v = len / (T - up / 2 - dn / 2); s = clamp(s, 0, T);
  if (s < up) return [v * s * s / up / 2, v * s / up]; if (s > T - dn) { const r = T - s; return [len - v * r * r / dn / 2, v * r / dn]; } return [v * (s - up / 2), v];
}

// ───────────────────────── shots ─────────────────────────
// A shot is (S, u, o) -> fills o.pos, o.look, o.fov, o.roll. u runs 0..1. S holds the people, the picture and `s`, the side of the line we film from.
const V = () => new THREE.Vector3(), t1 = V(), t2 = V();
/** Round the client: angle from where he faces (always on our side), distance, height, all moving from one value to another. */
const round = (S, o, a, d, h, k, look = S.head) => { const y = S.face + S.s * a, m = S.body; o.pos.set(m.x + Math.sin(y) * d, h, m.z + Math.cos(y) * d); o.look.copy(look); return k; };
const mv = (a, b, k) => lerp(a, b, k);
/** How far away the picture fills the frame at this lens. */
const fill = (S, fov, room = 1.18) => { const F = S.F, v = Math.tan(fov * PI / 360), tall = F.h * .5 / v, wide = F.w * .5 / (v * Math.max(.75, S.aspect)); return Math.max(tall, wide) * room; };

const SHOTS = {
  // Setting the room
  crane: (S, u, o) => { const k = ease(u); o.pos.set(mv(2.9, 1.55, k), mv(2.75, 1.38, k), mv(3.75, 2.75, k)); o.look.set(mv(-.5, -.35, k), mv(1.05, 1.12, k), mv(-1.6, -1.9, k)); o.fov = mv(50, 40, k); },
  puddle: (S, u, o) => { const k = glide(u); o.pos.set(mv(2.65, .85, k), mv(.24, .42, k), mv(2.55, 2.35, k)); o.look.set(mv(-.3, -.35, k), mv(.72, 1.0, k), -1.8); o.fov = 36; },
  tableTop: (S, u, o) => { const k = glide(u); o.pos.set(mv(-.70, .55, k), mv(1.02, 1.22, k), mv(.32, .55, k)); o.look.set(mv(-1.42, -.55, k), mv(.90, 1.04, k), mv(-.85, -1.3, k)); o.fov = mv(25, 33, k); },
  farWall: (S, u, o) => { const k = ease(u); o.pos.set(mv(2.45, 1.05, k), mv(1.20, 1.52, k), mv(-3.75, -3.35, k)); o.look.set(mv(-.4, -1.35, k), 1.15, mv(.6, 4.2, k)); o.fov = mv(44, 34, k); },
  lampFirst: (S, u, o) => { const k = ease(u); o.pos.set(mv(-1.95, -2.55, k), mv(1.75, 1.55, k), mv(1.05, 2.70, k)); o.look.set(mv(-1.02, -.1, k), mv(2.36, 1.12, k), mv(-.62, -1.4, k)); o.fov = mv(24, 40, k); },
  // He comes in
  doorFrame: (S, u, o) => { const k = glide(u); o.pos.set(mv(-.35, -.75, k), 1.36, mv(.70, 1.25, k)); o.look.set(lerp(-1.5, S.head.x, .75), lerp(1.25, S.head.y - .10, .7), Math.max(1.8, S.head.z)); o.fov = mv(30, 34, k); },
  across: (S, u, o) => { const k = ease(u); o.pos.set(mv(2.15, 1.50, k), mv(1.18, 1.42, k), mv(-2.95, -2.75, k)); o.look.copy(S.head); o.look.y -= .12; o.fov = mv(34, 26, k); },
  steps: (S, u, o) => { const k = ease(u); o.pos.set(S.body.x + mv(1.55, 1.25, k), mv(.26, .62, k), Math.max(S.body.z - mv(1.7, 1.35, k), 1.4)); o.look.set(S.body.x, mv(.22, 1.12, ease((u - .35) / .65)), S.body.z); o.fov = 34; },
  behindHim: (S, u, o) => { const k = glide(u); const z = S.body.z + 1.55, w = 4.25 - Math.log1p(Math.exp((4.25 - z) * 5)) / 5; /* waits beside the door until he has passed, then goes with him */ o.pos.set(S.body.x + mv(.82, .52, k), mv(1.60, 1.74, k), w); o.look.set(lerp(S.body.x, 0, .55), 1.28, w - 4.1); o.fov = 40; },
  chairs: (S, u, o) => { const k = glide(u); o.pos.set(mv(1.60, 1.25, k), mv(.92, 1.02, k), mv(2.35, 2.45, k)); o.look.set(S.head.x, S.head.y - .28, S.head.z); o.fov = mv(38, 32, k); },
  // Things
  files: (S, u, o) => { const k = glide(u); o.pos.set(mv(-.62, -.80, k), mv(1.02, .96, k), mv(-.02, .10, k)); o.look.set(-1.38, .84, -.70); o.fov = mv(25, 23, k); },
  mug: (S, u, o) => { const k = glide(u); o.pos.set(mv(1.10, 1.22, k), mv(.99, .93, k), mv(.42, .34, k)); o.look.set(1.60, .80, -.32); o.fov = mv(27, 23, k); },
  wheel: (S, u, o) => { const k = glide(u); o.pos.set(mv(-.72, -.85, k), mv(1.30, 1.24, k), mv(3.55, 3.75, k)); o.look.set(-1.55, 1.12, 5.05); o.fov = 27; },
  hanging: (S, u, o) => { const k = glide(u); o.pos.set(mv(.10, -.15, k), mv(1.72, 1.80, k), mv(1.25, 1.10, k)); o.look.set(-1.02, 2.40, -.62); o.fov = 22; },
  // The client
  medium: (S, u, o) => { const k = ease(u); round(S, o, mv(.62, .34, k), mv(1.95, 1.62, k), S.head.y - .06); o.look.y -= .13; o.fov = mv(31, 28, k); },
  low: (S, u, o) => { const k = glide(u); round(S, o, mv(.26, .50, k), mv(1.95, 1.80, k), 1.12); o.look.y -= .06; o.fov = mv(35, 32, k); },
  profile: (S, u, o) => { const k = glide(u); round(S, o, mv(1.28, 1.05, k), mv(2.35, 2.2, k), S.head.y - .02); o.look.y -= .10; o.fov = 21; },
  hands: (S, u, o) => { const k = glide(u); round(S, o, mv(.80, .45, k), mv(1.02, .92, k), S.hands.y + mv(.24, .16, k), k, S.hands); o.fov = mv(27, 24, k); },
  wide: (S, u, o) => { const k = ease(u); o.pos.set(S.s * mv(1.85, 1.10, k), mv(1.50, 1.40, k), mv(2.75, 2.45, k)); o.look.set(lerp(S.body.x, S.F.pos.x, .35), 1.22, lerp(S.body.z, S.F.pos.z, .3)); o.fov = mv(43, 38, k); },
  close: (S, u, o) => { const k = ease(u); round(S, o, mv(.42, .30, k), mv(1.30, 1.10, k), S.head.y - .01); o.look.y -= .015; o.fov = mv(25, 21, k); },
  listen: (S, u, o) => { const k = ease(u); round(S, o, mv(.74, .98, k), mv(1.42, 1.50, k), S.head.y + .05); o.look.y -= .05; o.fov = 25; },
  // Him and the picture
  shoulder: (S, u, o) => { const k = glide(u), F = S.F; t1.copy(S.head).sub(F.pos); t1.y = 0; const l = Math.max(.4, t1.length()); t1.divideScalar(l); o.pos.set(S.head.x + t1.x * .92 + t1.z * S.l * mv(.50, .36, k), S.head.y + mv(.13, .06, k), S.head.z + t1.z * .92 - t1.x * S.l * mv(.50, .36, k)); o.look.copy(F.pos).lerp(S.head, .08); o.fov = mv(38, 33, k); },
  both: (S, u, o) => { // from beside the picture, his face lit by it
    const k = glide(u), F = S.F; t1.copy(F.n); t2.set(F.n.z, 0, -F.n.x).multiplyScalar(S.l * mv(.62, .42, k) * (F.w * .5 + .35)); o.pos.copy(F.pos).addScaledVector(t1, .55).add(t2); o.pos.y = clamp(F.pos.y, 1.25, 1.75); o.look.copy(S.head); o.look.y -= .10; o.fov = mv(27, 23, k); },
  // The target
  pushIn: (S, u, o) => { const k = ease(u), F = S.F, f = mv(33, 27, k), d = fill(S, f, mv(1.75, 1.02, k)); aroundPicture(S, o, S.l * mv(.34, .05, k), d, mv(.10, .0, k)); o.fov = f; },
  slide: (S, u, o) => { const k = ease(u), f = 26, d = fill(S, f, mv(1.12, 1.02, k)); aroundPicture(S, o, S.l * mv(.62, .02, k), d, .03); o.fov = f; },
  drift: (S, u, o) => { const k = glide(u), F = S.F, f = mv(24, 21, k), d = fill(S, 22, .92); aroundPicture(S, o, S.l * mv(.04, .26, k), d, mv(-.05, .04, k)); o.look.y += F.h * mv(-.16, .20, k); o.fov = f; },
  // Out
  lastLook: (S, u, o) => { const k = ease(u); o.pos.set(lerp(S.body.x, 0, .3) + S.s * .28, 1.52, S.body.z < -1.2 ? mv(1.05, .62, k) : Math.min(2.6, S.body.z + mv(2.5, 2.1, k))); o.look.copy(S.head); o.look.y -= .05; o.fov = mv(27, 21, k); },
  leave: (S, u, o) => { const k = u * u * (1.6 - .6 * u); o.pos.set(mv(.15, -1.50, ease(u * 1.25)), 1.58, mv(1.75, 4.55, k)); o.look.set(mv(-1.15, -1.55, ease(u * 1.6)), mv(1.36, 1.42, u), 8.2); o.fov = mv(38, 47, k); },
};
/** On an arc round the middle of the picture; angle 0 is straight in front of it. */
function aroundPicture(S, o, a, d, lift) {
  const F = S.F, y = Math.atan2(F.n.x, F.n.z) + a + S.dodge, flat = Math.sqrt(Math.max(.2, 1 - F.n.y * F.n.y));
  o.pos.set(F.pos.x + Math.sin(y) * d * flat, clamp(F.pos.y + F.n.y * d + lift * d, .5, 1.95), F.pos.z + Math.cos(y) * d * flat); o.look.copy(F.pos);
}
const PICTURE = new Set(['pushIn', 'slide', 'drift']), DODGE = [0, .22, -.22, .42, -.42, .62, -.62, .8, -.8];
/** Before a shot of the picture starts: the smallest swing sideways that keeps him out of the line of sight the whole way. */
function dodge(S, shot, o, inside) {
  S.dodge = 0; if (!PICTURE.has(shot.name)) return; let best = 0, room = -1; const F = S.F.pos;
  for (const a of DODGE) {
    S.dodge = a * S.l; let gap = 9;
    for (const u of [0, .5, 1]) { shot.fn(S, u, o); const px = o.pos.x, pz = o.pos.z; inside(o.pos, .22); gap = Math.min(gap, .9 - Math.hypot(o.pos.x - px, o.pos.z - pz)); const dx = o.pos.x - F.x, dz = o.pos.z - F.z, k = clamp(((S.body.x - F.x) * dx + (S.body.z - F.z) * dz) / (dx * dx + dz * dz || 1), 0, 1.15); gap = Math.min(gap, Math.hypot(F.x + dx * k - S.body.x, F.z + dz * k - S.body.z)); const q = clamp(((-1.55 - F.x) * dx + (-.90 - F.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); gap = Math.min(gap, 2.2 * Math.hypot(F.x + dx * q + 1.55, F.z + dz * q + .90)); /* the desk lamp */ }
    if (gap > .52) { best = S.dodge; break; } if (gap > room) { room = gap; best = S.dodge; }
  }
  S.dodge = best;
}

// Seven ways to cut it. pre = him, before the picture comes on; post = after we have seen the target.
const CUTS = [
  { open: 'crane', enter: 'across', away: 'files', pre: ['medium', 'hands', 'low'], show: ['shoulder', 'pushIn'], post: ['close', 'both', 'hands', 'wide'] },
  { open: 'puddle', enter: 'doorFrame', away: 'hanging', pre: ['low', 'profile', 'hands'], show: ['shoulder', 'slide'], post: ['listen', 'drift', 'medium', 'close'] },
  { open: 'tableTop', enter: 'steps', away: 'wheel', pre: ['wide', 'close', 'hands'], show: ['both', 'pushIn'], post: ['medium', 'drift', 'low', 'listen'] },
  { open: 'farWall', enter: 'chairs', away: 'mug', pre: ['profile', 'medium', 'hands'], show: ['wide', 'pushIn'], post: ['both', 'close', 'shoulder', 'listen'] },
  { open: 'lampFirst', enter: 'behindHim', away: 'files', pre: ['medium', 'listen', 'low'], show: ['shoulder', 'drift'], post: ['close', 'hands', 'both', 'medium'] },
  { open: 'puddle', enter: 'across', away: 'mug', pre: ['hands', 'low', 'medium'], show: ['both', 'slide'], post: ['shoulder', 'close', 'profile', 'wide'] },
  { open: 'crane', enter: 'steps', away: 'hanging', pre: ['close', 'wide', 'profile'], show: ['shoulder', 'pushIn'], post: ['medium', 'drift', 'close', 'hands'] },
];
const KINDS = ['hologram', 'projector', 'tv4k', 'tvSmall', 'tvOld', 'photos'];

// ───────────────────────── the film ─────────────────────────
/** plain = without a staged entrance: in through the door and across the room. */
function plan(seed, B, clients, plain = false) {
  const r = rng((seed | 0) + 7919); for (let i = 0; i < 6; i++) r();
  const ids = Object.keys(clients), pick = (a) => a[Math.floor(r() * a.length) % a.length], id = pick(ids), who = clients[id], act = Math.floor(r() * who.acts.length) % who.acts.length;
  const kind = pick(KINDS), slot = Math.floor(r() * 4) % 4, cut = pick(CUTS), coin = r() < .5 ? 1 : -1, v = r();
  const side = kind === 'projector' && slot === 1 ? -1 : coin, aside = kind === 'projector' && slot === 2 && cut.away === 'files' ? 'mug' : cut.away; // the projector itself would stand in front of the lens
  const vague = kind === 'photos' ? (v < .35 ? 0 : v < .7 ? .5 : .85) : kind === 'hologram' ? (v < .7 ? 0 : .45) : v < .62 ? 0 : v < .86 ? .4 : .75;
  // The act, item by item, with the walks between marks put in.
  const M = B.marks, markOf = (k) => (typeof k === 'number' ? M.client[((k % M.client.length) + M.client.length) % M.client.length] : k === 'door' ? { ...M.door, yaw: PI } : k === 'table' ? M.client[0] : k && typeof k === 'object' ? { x: k.x, z: k.z, y: 0, yaw: k.yaw || 0 } : null);
  const has = (c) => c in who.clips, rest = ['stand', 'idle', 'look'].find(has) || Object.keys(who.clips)[0], step = who.stride || 1.4, speed = clamp(step / ((has('walk') && who.clips.walk.dur) || 1.1), .85, 1.6);
  const items = (who.acts[act] && who.acts[act].length ? who.acts[act] : [{ clip: rest, dur: 12 }]).map((i) => ({ clip: has(i.clip) ? i.clip : rest, dur: Math.max(1, i.dur || 3), mark: markOf(i.mark), look: i.look || 'players', side: i.side || null }));
  let at = items[0].mark || M.client[0]; const first = at, open = 5.0 + r() * .8, enter = open - .35; // he is in the doorway when we cut to him
  const way = route(M.outside, first), len = way.getLength(), full = len / speed, skipAt = open + 3.4 + r() * .5, away = 2.0 + r() * .5;
  // While we look at something else he covers the rest of the room, so the entrance never drags.
  // Most of the time the entrance is one of the four in entrances.js that belong to this client; then the act and its shots simply follow on from it.
  const entry = plain ? null : planEntrance({ id, act, r, who, B, first, firstClip: items[0].side ? null : items[0].clip, kind, slot, aside: { name: aside, fn: SHOTS[aside] } });
  const arrive = entry ? entry.arrive : Math.max(skipAt + away + 1.1, Math.min(enter + full, skipAt + away + 1.5)), walks = entry ? [] : [{ t0: enter, t1: arrive, way, len, speed, from: PI, to: first.yaw, cutAt: skipAt + away * .5 }], beats = [];
  let t = arrive; const limit = 24;
  for (const i of items) {
    if (t - arrive > limit) break; const m = i.mark || at;
    if (Math.hypot(m.x - at.x, m.z - at.z) > .3) { const w = route(at, m), l = w.getLength(), T = l / (speed * .88) + .55; walks.push({ t0: t, t1: t + T, way: w, len: l, speed, from: at.yaw, to: m.yaw, cutAt: -1 }); t += T; at = m; }
    beats.push({ t0: t, t1: t + i.dur, clip: i.clip, look: i.look, mark: at, side: i.side, aim: null }); t += i.dur;
  }
  if (entry) beats[0].begun = entry.begun;
  if (t - arrive < 13) { beats.push({ t0: t, t1: arrive + 13, clip: rest, look: 'players', mark: at }); t = arrive + 13; }
  const over = Math.min(t, arrive + limit + 3);
  let on = null; for (const b of beats) if (b.look === 'display' && b.t0 - arrive > 1.8 && b.t0 < over - 7) { on = b.t0; break; } if (on == null) on = arrive + (over - arrive) * .40; on = clamp(on, arrive + 2.4, over - 7);

  // Cutting: evenly breathing lengths, nudged onto the moment he starts something.
  const shots = [], cutTimes = beats.map((b) => b.t0 + .14), put = (name, a, b) => shots.push({ name, fn: SHOTS[name], t0: a, t1: b });
  const run = (names, a, b, want) => { const n = clamp(Math.round((b - a) / want), 1, names.length); let x = a; for (let i = 0; i < n; i++) { let y = i === n - 1 ? b : a + (b - a) * (i + 1 + (r() - .5) * .22) / n; if (i < n - 1) for (const c of cutTimes) if (Math.abs(c - y) < .7 && c - x > 1.7 && b - c > 1.7) { y = c; break; } put(names[i], x, y); x = y; } };
  const shy = beats.some((b) => /point|hand|phone|sit|smoke|coin|paper|case|glove/i.test(b.clip)); const pre = cut.pre.slice(); if (shy && pre.includes('hands')) { pre.splice(pre.indexOf('hands'), 1); pre.splice(1, 0, 'hands'); }
  if (entry) { shots.push(...entry.shots); if (entry.pre in SHOTS) { const i = pre.indexOf(entry.pre); if (i >= 0) pre.splice(i, 1); pre.unshift(entry.pre); } }
  else { put(cut.open, 0, open); put(cut.enter, open, skipAt); put(aside, skipAt, skipAt + away); }
  run(pre, entry ? entry.cut : skipAt + away, on - .3, 3.5); const s1 = on + 2.3, s2 = Math.min(s1 + 4.6, over - 2.6); put(cut.show[0], on - .3, s1); put(cut.show[1], s1, s2);
  const last = 2.9, end = over; if (end - last - s2 > 1.9) { run(cut.post, s2, end - last, 3.4); put('lastLook', end - last, end); } else put('lastLook', s2, end);
  put('leave', end, end + 3.3);
  return { entry, landed: false, id, who, act, kind, slot, side, vague, walks, beats, shots, on, arrive, open, passed: skipAt, end, stop: end + 3.3, rest, index: ids.indexOf(id) };
}

export function playBriefing({ ctx, seed = 1, targetKind = 'man', onDone = () => {} }) {
  const B = ctx.bunker || (ctx.bunker = buildBunker(ctx)), root = new THREE.Vector3(...B.origin), o = { pos: V(), look: V(), fov: 40, roll: 0 };
  let P = null, A = null, D = null, time = 0, ended = false, keepFov = 0, shotNow = null, playing = null, stirred = false, lit = false, card = null;
  const S = { head: V(), hands: V(), body: V(), F: null, face: 0, s: 1, l: 1, dodge: 0, aspect: 1.6 }, raw = { head: V(), hands: V(), body: V() }, L = V(), Rr = V(), look = V(), eye = V();

  // One soft veil for the way in and the way out, and a line of text only when the director has written one.
  const veil = document.createElement('div'); veil.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:6;background:#000;opacity:1'; document.body.append(veil);
  let words = null, said = '';
  const say = (text) => { if (text === said) return; said = text; if (!text) { if (words) words.style.opacity = 0; return; } if (!words) { words = document.createElement('div'); words.setAttribute('role', 'status'); words.style.cssText = 'position:fixed;left:50%;bottom:clamp(28px,8vh,84px);transform:translateX(-50%);max-width:min(760px,86vw);z-index:7;pointer-events:none;text-align:center;font:600 clamp(17px,2.1vw,25px)/1.35 Overpass,Arial,sans-serif;color:#f5efe2;text-shadow:0 1px 2px rgba(0,0,0,.9),0 0 14px rgba(0,0,0,.7);opacity:0;transition:opacity .25s'; document.body.append(words); } words.textContent = text; words.style.opacity = 1; };
  let lines = [];

  B.show(true); B.door.set(0, 0); B.door.day(0);
  const start = (plain = false) => {
    const list = CLIENTS && Object.keys(CLIENTS).length ? CLIENTS : { man: { ...PEOPLE.man, acts: [[{ clip: 'stand', dur: 5, mark: 0, look: 'players' }, { clip: 'look', dur: 8, mark: 0, look: 'display' }]] } };
    P = plan(seed, B, list, plain); D = B.displays[P.kind]; D.place(P.slot).arm(targetKind, P.vague); S.F = D.focus; S.s = P.side;
    // Pointing: the arm that needs the smallest turn of the body, and then exactly that turn.
    for (const b of P.beats) if (b.side && CAST && CAST.POINT) {
      const w = turn(b.mark.yaw, Math.atan2(S.F.pos.x - b.mark.x, S.F.pos.z - b.mark.z)); let best = 9;
      for (const k in b.side) { const q = turn(CAST.POINT[k], w); if (b.side[k] in P.who.clips && Math.abs(q) < best) { best = Math.abs(q); b.clip = b.side[k]; b.aim = clamp(q, -.75, .75); } }
    }
    let pool = actors.get(B); if (!pool) actors.set(B, pool = new Map()); A = pool.get(P.id); if (!A) pool.set(P.id, A = new Actor(B.group, P.who, { like: B.material, figure: B.material.uniforms.figures.value[0] }));
    A.show(false); A.pos.set(B.marks.outside.x, 0, B.marks.outside.z); A.yaw = PI;
    if (P.entry) try { P.entry.begin(A); } catch (e) { console.error(e); P.entry.end(); return start(true); }
    const mine = STORY[P.id] || STORY[`client${P.index + 1}`] || []; lines = (mine[P.act] || []).filter((l) => l && l.text); lines.sort((a, b) => a.at - b.at);
    api.client = P.id; api.display = P.kind; api.vague = P.vague; api.length = P.stop;
  };

  /** The card he pushed across the table stays there once his hand is gone. */
  const leaveCard = () => {
    if (card || !CAST || !CAST.buildPhoto) return; card = new THREE.Mesh(CAST.buildPhoto().geometry(), B.material); const h = P.who.hand || -1, x = h * CAST.PHOTO.x, z = CAST.PHOTO.z, s = Math.sin(A.yaw), c = Math.cos(A.yaw);
    card.position.set(A.pos.x + x * c + z * s, CAST.SPACE.table + .0014, A.pos.z - x * s + z * c); card.rotation.y = A.yaw - h * .05; B.group.add(card);
  };

  /** Where he is and what he does at this moment. */
  const direct = (dt) => {
    if (P.entry && !P.landed) { P.entry.drive(time); if (time < P.arrive) return; P.landed = true; }
    const wk = P.walks.find((w) => time >= w.t0 && time < w.t1), inRoom = !!P.entry || time >= P.walks[0].t0; A.show(inRoom); if (!inRoom) return;
    if (wk) {
      const T = wk.t1 - wk.t0, s = time - wk.t0; let d, v;
      if (wk.cutAt > 0 && time < wk.cutAt) { v = wk.speed; d = Math.min(v * s, wk.len * .8); }
      else if (wk.cutAt > 0) { const left = wk.t1 - wk.cutAt, piece = Math.min(wk.len, wk.speed * (left - .33)); [d, v] = pace(s - (wk.cutAt - wk.t0) + .5, piece + wk.speed * .25, left + .5); d = wk.len - piece + Math.max(0, d - wk.speed * .25); }
      else [d, v] = pace(s, wk.len, T);
      const u = clamp(d / wk.len); wk.way.getPointAt(u, L); wk.way.getTangentAt(Math.min(.999, Math.max(.001, u)), Rr); A.pos.set(L.x, 0, L.z); let y = Math.atan2(Rr.x, Rr.z);
      if (wk.cutAt < 0) y += turn(y, wk.from) * (1 - ease(s / .75)); y += turn(y, wk.to) * ease((s - T + .85) / .85);
      A.yaw = y; if (playing !== wk) { playing = wk; A.play(A.has('walk') ? 'walk' : P.rest, { fade: wk.cutAt > 0 ? 0 : .35 }); }
      if (A.clip === 'walk') A.cur.speed = Math.max(.12, v * P.who.clips.walk.dur / (P.who.stride || 1.4));
      if (time > wk.t1 - .32) { const n = P.beats.find((b) => b.t0 >= wk.t1 - .01); if (n && playing === wk && A.clip === 'walk') { A.play(n.clip, { fade: .42 }); n.begun = true; } }
    } else {
      let b = P.beats[P.beats.length - 1]; for (const q of P.beats) if (time >= q.t0 && time < q.t1) { b = q; break; }
      if (playing !== b) { if (PUSHED.test(A.clip) && playing && PUSHED.test(playing.clip || '')) leaveCard(); const same = A.clip === b.clip && !P.who.clips[b.clip].once; playing = b; if (!b.begun && !same) A.play(b.clip, { fade: .5 }); }
      else if (A.done && P.who.clips[A.clip].once && time > b.t1) A.play(P.rest, { fade: .6 });
      // The body follows the eyes a little; the clip itself does the rest.
      const m = b.mark; A.pos.x += (m.x - A.pos.x) * (1 - Math.exp(-dt * 6)); A.pos.z += (m.z - A.pos.z) * (1 - Math.exp(-dt * 6));
      if (OWN_TURN.test(A.clip)) return; // these turn on their own feet
      const q = b.look === 'display' ? S.F.pos : b.look === 'table' ? B.marks.table : b.look === 'players' ? B.marks.players : null, want = q ? turn(m.yaw, Math.atan2(q.x - m.x, q.z - m.z)) : S.s * .38;
      const by = ON_CHAIR.test(b.clip) ? 0 : b.aim != null ? b.aim : clamp(want, -.62, .62) * (b.look === 'table' ? .4 : .85);
      A.yaw += turn(A.yaw, m.yaw + by) * (1 - Math.exp(-dt * 2.1));
    }
  };

  const watch = (dt, cut) => {
    A.bone(HEAD, raw.head, .92); raw.head.y += .07 * A.scale; A.bone(HANDS[0], raw.hands, .52); A.bone(HANDS[1], L, .52); // the higher hand is the one that is doing something
    if (Math.abs(raw.hands.y - L.y) < .08) raw.hands.lerp(L, .5); else if (L.y > raw.hands.y) raw.hands.copy(L);
    raw.body.copy(A.pos); if (A.clip === 'pace') { raw.body.x = raw.head.x; raw.body.z = raw.head.z; } const k = cut ? 1 : 1 - Math.exp(-dt * 4.2), kh = cut ? 1 : 1 - Math.exp(-dt * 3); S.head.lerp(raw.head, k); S.hands.lerp(raw.hands, kh); S.body.lerp(raw.body, cut ? 1 : 1 - Math.exp(-dt * 6));
    const b = P.beats.reduce((a, q) => (time >= q.t0 - .6 ? q : a), P.beats[0]); S.face += turn(S.face, b.mark.yaw) * (cut ? 1 : 1 - Math.exp(-dt * 1.4));
    // Which side of the line between him and the picture our cameras stand on: settled at the cut, the same for every kind of shot.
    if (cut) { const y = S.face + S.s * .6, x = S.body.x - S.F.pos.x, z = S.body.z - S.F.pos.z; S.l = z * Math.sin(y) - x * Math.cos(y) >= 0 ? 1 : -1; }
  };

  const finish = () => {
    if (ended) return; ended = true; say(''); if (words) setTimeout(() => words.remove(), 300);
    if (keepFov) { camRef.fov = keepFov; camRef.updateProjectionMatrix(); }
    if (P && P.entry) P.entry.end(); if (A) A.show(false); if (card) { card.removeFromParent(); card.geometry.dispose(); card = null; } B.door.set(0, 0); B.door.day(0); B.show(false);
    veil.style.transition = 'opacity .9s ease-out'; onDone(); requestAnimationFrame(() => requestAnimationFrame(() => { veil.style.opacity = 0; })); setTimeout(() => veil.remove(), 1200);
  };
  let camRef = null;

  const api = {
    client: '', display: '', vague: 0, length: 0,
    skip() { if (!ended) { veil.style.background = '#f5efe2'; veil.style.opacity = 1; finish(); } },
    update(t, dt, camera) {
      if (ended) return; camRef = camera; if (!keepFov) keepFov = camera.fov;
      if (!P) { if ((!CLIENTS && !asked) || !ready()) { B.update(t, dt); return; } start(); }
      time += dt; S.aspect = camera.aspect;

      // The door: the wheel turns, a breath, then the weight of the steel.
      const T0 = P.open, close = P.passed + .1, w = ease((time - T0 + 2.0) / 1.5), go = ease((time - T0 + .75) / 1.7), back = ease((time - close) / 1.6), bye = ease((time - P.end - .1) / 1.8);
      const entry = P.entry, inside = time < P.end - 1;
      if (entry && inside) { /* the entrance has the door, see below */ } else if (inside) { B.door.set(go * (1 - back), w * 1.25 * (1 - ease((time - close - 1.4) / 1.2))); B.door.day(.045 * go * (1 - back)); } else { B.door.set(bye, ease((time - P.end + .85) / 1.0) * 1.25); B.door.day(bye); }
      if (!entry && !stirred && time > T0 - .4) { stirred = true; B.stir(1); }
      if (!lit && time > P.on) { lit = true; D.show(targetKind, P.vague); }

      direct(dt); A.update(dt); if (entry) entry.room(time, dt, inside); let shot = P.shots[P.shots.length - 1]; for (const s of P.shots) if (time < s.t1) { shot = s; break; }
      const cut = shot !== shotNow; shotNow = shot; watch(dt, cut); B.update(t, dt); if (cut) dodge(S, shot, o, B.inside);

      shot.fn(S, clamp((time - shot.t0) / (shot.t1 - shot.t0)), o);
      // A camera on a head, held by someone who breathes: centimetres, never a shake.
      o.pos.x += Math.sin(time * .71) * .006 + Math.sin(time * 1.13 + 2) * .003; o.pos.y += Math.sin(time * .93 + 1) * .005; o.look.y += Math.sin(time * .57 + 3) * .004;
      if (shot.name !== 'leave') B.inside(o.pos, .22);
      if (A.mesh.visible) { const dx = o.pos.x - raw.body.x, dz = o.pos.z - raw.body.z, d = Math.hypot(dx, dz) || .001, min = .58; if (d < min) { o.pos.x += dx / d * (min - d); o.pos.z += dz / d * (min - d); } }
      if (entry && shot.name !== 'leave') entry.clear(o.pos);
      eye.copy(o.pos).add(root); look.copy(o.look).add(root); camera.position.copy(eye); camera.up.set(0, 1, 0); camera.lookAt(look);
      const narrow = clamp(1.55 / camera.aspect, 1, 1.9); camera.fov = Math.atan(Math.tan(o.fov * PI / 360) * narrow) * 360 / PI; camera.updateProjectionMatrix(); camera.updateMatrixWorld();

      if (time < 1.6) veil.style.opacity = String(1 - ease(time / 1.6)); else { const k = ease((time - P.stop + 1.15) / 1.1); if (k > 0) veil.style.background = '#f5efe2'; veil.style.opacity = String(k); }
      if (lines.length) { const s = time - P.arrive; let now = ''; for (let i = 0; i < lines.length; i++) { const l = lines[i], stay = Math.min(i + 1 < lines.length ? lines[i + 1].at : 1e9, l.at + clamp(l.text.length * .065, 1.8, 6.5)); if (s >= l.at && s < stay) now = l.text; } say(now); }
      if (time >= P.stop) finish();
    },
  };
  return api;
}
