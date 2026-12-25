// THE BRIEFING. A short film, cut together from a seed: who comes in, what he does, how the target is shown, where that is in
// the room, and how it is shot. Everyone in a party who passes the same seed sees the same film.
//
//   playBriefing({ ctx, seed, targetKind, onDone }) -> { update(t, dt, camera), skip(), client, display, vague, length }
//     The room is built on first use and kept as ctx.bunker. onDone is called once, on white daylight, after which the room is hidden.
//
// Grammar: the door and the entrance, what he does with himself, over his shoulder to the picture he points at, the target, his face
// again, a last look, the door. Cameras stay on one side of the line he looks along. About twenty seconds: every scene is written at
// full length (the acts in clients.js, the entrances in entrances.js) and then cut to half of it, on movement. Between two shots he may
// have moved on; within a shot nobody hurries.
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
const PUSHED = /^slidePhoto/, OWN_TURN = /^(turnAway|away|turnBack)$/, ON_CHAIR = /^sit$|^seated$|Seated$|^standUp$/, POINTS = /^point/;
const PLAIN = /^(stand|stare|glance|idle|look)$/, WHOLE = /^polishGlasses$/;             // says little by itself; must never be cut into
// A 2 or 3 behind a name is another way of doing the same thing. Everything here asks for the plain name, so that a new variant is treated like the first.
const PLAINLY = new Map(), base = (n) => { let b = PLAINLY.get(n); if (b === undefined) PLAINLY.set(n, b = n.replace(/\d(?=Seated$|$)/, '').replace(/^seatedSeated$/, 'seated').replace(/^drum/, 'tap')); return b; };
/** The nerd has his glasses between his fingers: until the clip is over nothing else may move his head or his arms. */
const glassy = (id, n) => /^(polish|adjust)Glasses|^straighten$/.test(n) || (id === 'nerd' && base(n) === 'fidget');
const HANDY = /^(cuffs|gloves|knuckles|slidePhoto|caneTap|tap)/, MEETS_EYES = /^(stand|stare|stareSeated|leaning|seated|idle)$/; // played with the hands; he looks at the players
/** Where a clip is entered when we cut to it: past the moment in which nothing has happened yet. */
const IN = { slidePhoto: .17, lean: .14, turnBack: .12, sit: .13, turnAway: .06, checkDoor: .10, nod: .05, nodSeated: .05, knuckles: .08, scar: .08, cuffs: .08, gloves: .10, fidget: .06, caneTap: .15, pace: .04, polishGlasses: .02, adjustGlasses: .03, refuse: .05, point: .13, pointRight: .13, pointAhead: .13 }, inOf = (n) => IN[n] ?? IN[base(n)] ?? 0;
/** The phase at which the hand has let go of the card on the table. */
const GONE = { slidePhoto: .77, slidePhoto2: .80, slidePhoto3: .75 }, goneOf = (n) => GONE[n] ?? .80;
const AIM = [.35, .70]; // when a pointing arm is out, for a clip that does not say so itself
const PACE = 1.08, WHOLE_PACE = 1.12, LEAVE = 1.65;
const actors = new WeakMap(); // room -> Map(client id -> Actor), so a client is only built once

// ───────────────────────── walking through the room ─────────────────────────
/** From the door to a mark, round the left end of the table with room for a hip. */
function route(a, b) {
  const left = b.x < -1.95, P = [[a.x, a.z], [-1.58, 3.7], [-2.20, 2.0]]; if (!left || b.z < 0) P.push([-2.54, .50]); if (!left) { P.push([-2.44, -1.05], [-2.24, -1.62]); if (b.z > -2.3) P.push([-1.55, -1.80]); } if (b.x > 1.95) P.push([1.45, -1.70], [2.30, -1.56]);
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
  specs: (S, u, o) => { const k = glide(u); round(S, o, mv(.36, .24, k), mv(1.34, 1.24, k), S.head.y - .03); o.look.y -= .14; o.fov = mv(34, 32, k); }, // face and both hands, for as long as he is busy with them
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
  leave: (S, q, o) => { const u = lerp(.40, 1, q), k = u * u * (1.6 - .6 * u); /* already on our way when we cut to it */ o.pos.set(mv(.15, -1.50, ease(u * 1.25)), 1.58, mv(1.75, 4.55, k)); o.look.set(mv(-1.15, -1.55, ease(u * 1.6)), mv(1.36, 1.42, u), 8.2); o.fov = mv(38, 47, k); },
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

// Seven ways to cut it. open, enter = the plain way in; pre = him, before the picture comes on; show = him with the picture, the picture; post = after we have seen the target.
const CUTS = [
  { open: 'crane', enter: 'across', pre: ['medium', 'hands', 'low'], show: ['shoulder', 'pushIn'], post: ['close', 'both', 'hands', 'wide'] },
  { open: 'puddle', enter: 'doorFrame', pre: ['low', 'profile', 'hands'], show: ['shoulder', 'slide'], post: ['listen', 'drift', 'medium', 'close'] },
  { open: 'tableTop', enter: 'steps', pre: ['wide', 'close', 'hands'], show: ['both', 'pushIn'], post: ['medium', 'drift', 'low', 'listen'] },
  { open: 'farWall', enter: 'chairs', pre: ['profile', 'medium', 'hands'], show: ['wide', 'pushIn'], post: ['both', 'close', 'shoulder', 'listen'] },
  { open: 'lampFirst', enter: 'behindHim', pre: ['medium', 'listen', 'low'], show: ['shoulder', 'drift'], post: ['close', 'hands', 'both', 'medium'] },
  { open: 'puddle', enter: 'across', pre: ['hands', 'low', 'medium'], show: ['both', 'slide'], post: ['shoulder', 'close', 'profile', 'wide'] },
  { open: 'crane', enter: 'steps', pre: ['close', 'wide', 'profile'], show: ['shoulder', 'pushIn'], post: ['medium', 'drift', 'close', 'hands'] },
];
const KINDS = ['hologram', 'projector', 'tv4k', 'tvSmall', 'tvOld', 'photos'];

// ───────────────────────── the film ─────────────────────────
/** Where he stands and how he is turned when he points at `aim`: the arm on that side, straight out, feet and hips round far enough that it never crosses his chest, as open to the players as that allows. */
function stance(B, who, m, aim, coin, side) {
  const Q = (CAST && CAST.POINT) || { left: 1, right: -1, ahead: -.10 }, has = (c) => c in who.clips, cane = who.hand > 0, arms = []; // the one who leans on a cane has the other arm free
  const N = side || { left: 'point', right: 'pointRight', ahead: 'pointAhead' }, add = (clip, arm, q) => { if (has(clip)) arms.push([who.clips[clip].arm || arm, clip, q]); };
  add(N.left, 'l', Q.left); if (!cane) add(N.right, 'r', Q.right); add(N.ahead, cane ? 'l' : 'r', Q.ahead);
  if (!arms.length) arms.push(['l', '', .7], ['r', '', -.7]);
  const room = (x, z, r) => !B.free || B.free(x, z, r), G = B.marks.players; let best = null, low = 1e9;
  for (const ring of [0, .18, .36, .55, .75]) for (let i = 0; i < (ring ? 12 : 1); i++) {
    const x = m.x + Math.sin(i / 12 * PI * 2) * ring, z = m.z + Math.cos(i / 12 * PI * 2) * ring; if (ring && (!room(x, z, .27) || z > -1.2 && m.z < -1.2)) continue; // stays on his own side of the table
    const d = Math.hypot(aim.x - x, aim.z - z), w = Math.atan2(aim.x - x, aim.z - z), eyes = Math.atan2(G.x - x, G.z - z);
    for (const [arm, clip, q] of arms) {
      const yaw = w - q, cost = ring * 1.3 + Math.max(0, 1.30 - d) * 5 + Math.abs(turn(eyes, yaw)) * .5 + (base(clip) === 'pointAhead' ? .12 : 0) + (room(x, z, .24) ? 0 : .5) + (arm === (coin > 0 ? 'l' : 'r') ? 0 : .03);
      if (cost < low) { low = cost; best = { x, y: 0, z, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)), arm, clip }; }
    }
  }
  return best;
}

/** plain = without a staged entrance: in through the door and across the room. */
function plan(seed, B, clients, plain = false) {
  const r = rng((seed | 0) + 7919); for (let i = 0; i < 6; i++) r();
  const ids = Object.keys(clients), pick = (a) => a[Math.floor(r() * a.length) % a.length], id = pick(ids), who = clients[id], act = Math.floor(r() * who.acts.length) % who.acts.length;
  const kind = pick(KINDS), slot = Math.floor(r() * 4) % 4, cut = pick(CUTS), coin = r() < .5 ? 1 : -1, v = r();
  const side = kind === 'projector' && slot === 1 ? -1 : coin; // the projector itself would stand in front of the lens
  const vague = kind === 'photos' ? (v < .35 ? 0 : v < .7 ? .5 : .85) : kind === 'hologram' ? (v < .7 ? 0 : .45) : v < .62 ? 0 : v < .86 ? .4 : .75;
  const M = B.marks, markOf = (k) => (typeof k === 'number' ? M.client[((k % M.client.length) + M.client.length) % M.client.length] : k === 'door' ? { ...M.door, yaw: PI } : k === 'table' ? M.client[0] : k && typeof k === 'object' ? { x: k.x, z: k.z, y: 0, yaw: k.yaw || 0 } : null);
  const has = (c) => c in who.clips, rest = ['stand', 'idle', 'look'].find(has) || Object.keys(who.clips)[0], step = who.stride || 1.4, speed = clamp(step / ((has('walk') && who.clips.walk.dur) || 1.1), .85, 1.6);
  const items = (who.acts[act] && who.acts[act].length ? who.acts[act] : [{ clip: rest, dur: 12 }]).map((i) => ({ clip: has(i.clip) ? i.clip : rest, dur: Math.max(1, i.dur || 3), mark: markOf(i.mark), look: i.look || 'players', alts: i.alts || [] }));
  let at = items[0].mark || M.client[0]; for (const i of items) at = i.mark = i.mark || at;
  // Which of the ways to do each thing it is tonight. A stream of numbers of its own, so that everything else about the film stays what the seed says.
  const w = rng((seed | 0) + 40503); for (let i = 0; i < 5; i++) w(); const VARY = (CAST && CAST.VARIANTS) || {}, oneOf = (a) => a[Math.floor(w() * a.length) % a.length], anyOf = (n) => oneOf([n, ...(VARY[n] || [])].filter(has)), names = new Set(items.map((i) => i.clip));
  const paces = (n, m) => { if (!B.free) return true; const l = n === 'pace2' ? -1 : 1, c = Math.cos(m.yaw), s = Math.sin(m.yaw); return [[.45, .20], [.68, .06], [.45, -.06]].every(([x, z]) => B.free(m.x + l * x * c + z * s, m.z - l * x * s + z * c, .25)); }; // room on that side for a walk up and down
  for (const i of items) {
    let ways = [i.clip, ...i.alts].filter((n) => has(n) && (n === i.clip || !names.has(n))); if (base(i.clip) === 'pace') { const ok = ways.filter((n) => paces(n, i.mark)); if (ok.length) ways = ok; }
    i.clip = oneOf(ways); names.add(i.clip); i.kind = base(i.clip);
  }

  // ── the act: how long it would be, and what of it we show in half that time ──
  let full = 0, was = items[0].mark; for (const i of items) { if (full > 24) break; const d = Math.hypot(i.mark.x - was.x, i.mark.z - was.z); if (d > .3) full += d * 1.25 / (speed * .88) + .55; full += i.dur; was = i.mark; }
  const budget = clamp(full, 13, 27) * .5, len = (c, from = 0, to = 1, rate = PACE) => who.clips[c].dur * (to - from) / rate, item = (clip, like, look = 'players') => ({ clip, kind: base(clip), mark: like.mark, look, dur: who.clips[clip].dur }), glass = (i) => glassy(id, i.clip);
  const said = items.findIndex((i) => POINTS.test(i.clip)), mid = said >= 0 ? said : items.findIndex((i) => i.look === 'display' || ON_CHAIR.test(i.clip)), sits = has('sit') && items.some((i) => i.kind === 'sit');
  const card = !(kind === 'hologram' && slot === 0), usable = (i) => !ON_CHAIR.test(i.clip) && !POINTS.test(i.clip) && i.look !== 'display' && !/^(turnAway|away)$/.test(i.kind) && (card || !PUSHED.test(i.clip)); // the hologram stands where the photograph would have to go
  const before = items.slice(0, mid < 0 ? items.length : mid).filter(usable), later = mid < 0 ? [] : items.slice(said >= 0 ? mid + 1 : mid), after = later.filter(usable); if (!before.length) before.push(item(anyOf(rest), items[0]));
  const specs = before.find((i) => WHOLE.test(i.kind)), specsLate = !specs && after.find((i) => WHOLE.test(i.kind)), whole = specs || specsLate, need = whole ? len(whole.clip, 0, .94, WHOLE_PACE) : 0;
  // What he ends on.
  let post = []; const lean = later.find((i) => i.kind === 'lean'), off = later.find((i) => i.kind === 'turnAway'), chair = items.find((i) => i.kind === 'sit');
  if (specsLate) post = [specsLate]; else if (sits && chair) post = [{ ...chair, then: anyOf(['stareSeated', 'seated'].find(has) || rest) }]; else if (off) post = [{ ...off, then: anyOf(has('away') ? 'away' : rest) }]; else if (lean) post = [{ ...lean, then: anyOf(has('leaning') ? 'leaning' : rest) }];
  else { const nod = after.find((i) => i.kind === 'nod'); post = budget > 10.2 && after.length > 1 ? [after[0], nod && nod !== after[0] ? nod : after[after.length - 1]] : [nod || after[0] || item(anyOf(has('stare') ? 'stare' : rest), items[items.length - 1].kind === 'sit' ? items[0] : items[items.length - 1])]; }
  const show0 = whole ? 1.7 : 1.9, show1 = whole ? 3.75 : clamp(budget * .36, 3.85, 4.6), busy = (i) => (glass(i) && !WHOLE.test(i.kind) ? len(i.clip, inOf(i.clip), .92) : 0), last = specsLate ? 0 : Math.max(specs ? 1.35 : 1.5, busy(post[post.length - 1])), tail = specsLate ? need : sits ? 3.3 : post.length > 1 ? last + Math.max(1.6, busy(post[0])) : budget > 10.2 && post[0].then ? 3.1 : last; // busy = a hand at the glasses gets the time it needs
  const lead = Math.max(.3, budget - show0 - show1 - tail), W = lead + 1.05; // before the picture; the last steps of the entrance count as well
  // What he begins with: something of his own rather than just standing there, and a second thing when there is time.
  let opening = specs ? [specs] : [before[0]];
  if (!specs) {
    const own = before.filter((i) => !PLAIN.test(i.kind) && !PUSHED.test(i.clip) && !OWN_TURN.test(i.kind)); if (PLAIN.test(opening[0].kind) && own.length) opening = [own[0]]; if (PUSHED.test(opening[0].clip)) opening = [item(anyOf(rest), opening[0])];
    const push = before.find((i) => PUSHED.test(i.clip)), other = before.filter((i) => i !== opening[0] && !PLAIN.test(i.kind) && !PUSHED.test(i.clip) && !glass(i)).pop(), own0 = glass(opening[0]) ? len(opening[0].clip, 0, .92) + .75 : 0;
    if (push && W > Math.max(1.4, own0) + len(push.clip, inOf(push.clip), goneOf(push.clip))) opening.push(push); else if (other && W > Math.max(3.3, own0 + 1.5)) opening.push(other);
  }
  const first = opening[0].mark;

  // ── the way in ──
  const open0 = 5.0 + r() * .8, skip0 = 3.4 + r() * .5, away0 = 2.0 + r() * .5, open = open0 * .42, passed = open + skip0 * .62; // he is in the doorway when we cut to him
  const entry = plain ? null : planEntrance({ id, act, r, who, B, first, firstClip: opening[0].clip, kind, slot });
  const way = route(M.outside, first), arrive = entry ? entry.arrive : passed + 1.0 + away0 * .35, from = entry ? entry.cut : passed, walks = entry ? [] : [{ t0: open - .35, t1: arrive, way, len: way.getLength(), speed, from: PI, to: first.yaw, cutAt: passed }];
  const on = arrive + Math.max(lead, specs ? need - .3 : 0, glass(opening[0]) && !specs ? len(opening[0].clip, 0, .92) - .3 + (opening.length < 2 ? 0 : PUSHED.test(opening[1].clip) ? len(opening[1].clip, inOf(opening[1].clip), goneOf(opening[1].clip)) : 1.5) : 0, 1.25 - (arrive - from)), s1 = on + show0, s2 = s1 + show1, end = s2 + tail;

  // ── beats: what he does. cut = we cut to it, so he is simply there and in the middle of it ──
  const beats = [], beat = (i, t0, t1, o = {}) => beats.push({ t0, t1, clip: i.clip, look: i.look, mark: i.mark, then: i.then || anyOf(rest), in: inOf(i.clip), glass: glassy(id, i.clip), rate: WHOLE.test(base(i.clip)) ? WHOLE_PACE : who.clips[i.clip].once ? PACE : 1, cut: true, begun: false, arm: null, face: i.mark.yaw, ...o });
  let turnover = on; if (opening.length > 1) { const o = opening[1], c = who.clips[o.clip], all = c.once ? len(o.clip, inOf(o.clip)) : 9; turnover = PUSHED.test(o.clip) ? on - len(o.clip, inOf(o.clip), goneOf(o.clip)) : on - Math.min(all, (on - from) * .55, glass(opening[0]) ? 1.5 : 9); }
  beat(opening[0], arrive, turnover, { cut: false, in: 0, begun: !!(entry && entry.begun) }); if (opening.length > 1) beat(opening[1], turnover, on);
  const way3 = said >= 0 ? (/\d$/.exec(items[said].clip) || [''])[0] : oneOf(['', '2', '3'].filter((n) => has('point' + n)).concat(has('point') ? [] : [''])); // which of the three ways to point
  beat({ clip: rest, look: 'display', mark: said >= 0 ? items[said].mark : first }, on, s2, { shows: true, side: { left: 'point' + way3, right: 'pointRight' + way3, ahead: 'pointAhead' + way3 } });
  const half = post.length > 1 ? end - last : end; beat(post[0], s2, half); if (post.length > 1) beat(post[1], half, end);
  const G = B.marks; for (const b of beats) { // the body follows the eyes a little; the clip itself does the rest
    const q = b.look === 'table' ? G.table : b.look === 'players' ? G.players : null; if (q && !ON_CHAIR.test(b.clip) && !OWN_TURN.test(base(b.clip)) && base(b.clip) !== 'pace') b.face = b.mark.yaw + clamp(turn(b.mark.yaw, Math.atan2(q.x - b.mark.x, q.z - b.mark.z)), -.62, .62) * (b.look === 'table' ? .4 : .85);
  }

  // ── shots ──
  const shots = entry ? entry.shots.slice() : [], put = (name, a, b) => shots.push({ name, fn: SHOTS[name], t0: a, t1: b }); if (!entry) { put(cut.open, 0, open); put(cut.enter, open, passed); }
  const pre = cut.pre.filter((n) => n !== 'hands'); if (entry && entry.pre in SHOTS) { const i = pre.indexOf(entry.pre); if (i >= 0) pre.splice(i, 1); pre.unshift(entry.pre); }
  const handy = (i, n) => (glass(i) ? 'specs' : HANDY.test(i.kind) ? 'hands' : n), till = opening.length > 1 ? turnover : on;
  if (glass(opening[0])) { if (arrive - from > .95) { put(pre[0], from, arrive); put('specs', arrive, till); } else put('specs', from, till); if (till < on) put(handy(opening[1], pre[1] || 'medium'), till, on); } // the glasses come off, are rubbed and go back on under one steady eye
  else if (opening.length > 1) { put(pre[0], from, turnover); put(handy(opening[1], pre[1] || 'medium'), turnover, on); }
  else if (on - from > 3.4) { const m = from + (on - from) * (.44 + r() * .10); put(pre[0], from, m); put(handy(opening[0], pre[1] || 'close'), m, on); } else put(pre[0], from, on);
  put(cut.show[0], on, s1); put(cut.show[1], s1, s2);
  if (specsLate) put('specs', s2, end); else { if (tail - last > 1.1) put(glass(post[0]) ? 'specs' : cut.post.find((n) => /^(close|medium|low|listen|profile)$/.test(n)) || 'medium', s2, end - last); put(glass(post[post.length - 1]) ? 'specs' : 'lastLook', tail - last > 1.1 ? end - last : s2, end); }
  put('leave', end, end + LEAVE);
  return { entry, landed: false, shown: show0, id, who, act, kind, slot, side, vague, walks, beats, shots, on, lit: Math.max(0, on - .7), arrive, open, passed, end, stop: end + LEAVE, rest, index: ids.indexOf(id), sits: sits || !!(entry && /^(waiting|asleep)$/.test(entry.name)) };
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
  /** Eyes and arms back to the clip. */
  let arm = null, solids = null; const let_ = () => { arm = null; if (!A) return; if (A.look) A.look(null, 1, 8); if (A.point) { A.point('l', null); A.point('r', null); } if (A.reach) { A.reach('l', null); A.reach('r', null); } };
  /** The same at a cut, where nobody can see it happen: at rest at once. */
  const drop = () => { let_(); if (A.eye) A.eye.k = 0; if (A.hands) for (const h of [A.hands.l, A.hands.r]) if (h) { h.k = 0; if (h.was) h.was.k = 0; } };
  /** As long as his glasses are in his hand, and from a little before it takes them, he is all clip. Last word before every A.update. */
  const quiet = () => { let soon = false; for (const b of P.beats) if (b.glass && time > b.t0 - .75 && time < b.t0) soon = true; const now = !!A.clip && glassy(P.id, A.clip) && !A.done; if (now || soon) let_(); A.solids = now ? null : solids; };
  const start = (plain = false) => {
    const list = CLIENTS && Object.keys(CLIENTS).length ? CLIENTS : { man: { ...PEOPLE.man, acts: [[{ clip: 'stand', dur: 5, mark: 0, look: 'players' }, { clip: 'look', dur: 8, mark: 0, look: 'display' }]] } };
    P = plan(seed, B, list, plain); D = B.displays[P.kind]; D.place(P.slot).arm(targetKind, P.vague); S.F = D.focus; S.s = P.side;
    // He stands so that one arm has a clear line to the very picture that shows the target; the bones do the last degrees (Actor.point).
    for (const b of P.beats) if (b.shows) { const q = stance(B, P.who, b.mark, S.F.aim || S.F.pos, P.side, b.side); b.face = q.yaw; b.sway = clamp(turn(q.yaw, b.mark.yaw), -1, 1) * .22; b.mark = q; b.arm = q.arm; if (q.clip) { const c = P.who.clips[q.clip]; b.clip = q.clip; b.aim = c.aim || AIM; b.in = clamp(b.aim[0] - .72 / c.dur, .04, .5); b.rate = clamp((b.aim[1] - b.in) * c.dur / (P.shown - .15), .86, 1.12); } } // cut to just before the arm goes out; it comes down as the picture fills the screen
    let pool = actors.get(B); if (!pool) actors.set(B, pool = new Map()); A = pool.get(P.id); if (!A) pool.set(P.id, A = new Actor(B.group, P.who, { like: B.material, figure: B.material.uniforms.figures.value[0] }));
    A.show(false); A.pos.set(B.marks.outside.x, 0, B.marks.outside.z); A.yaw = PI; drop(); A.solids = solids = B.bodies ? B.bodies(P.sits ? 3 : null) : [];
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
    if (P.entry && !P.landed) { P.entry.drive(time); if (time < P.arrive) return; P.landed = true; if (A.clip !== P.beats[0].clip) P.beats[0].cut = true; }
    const wk = P.walks.find((w) => time >= w.t0 && time < w.t1), inRoom = !!P.entry || time >= P.walks[0].t0; A.show(inRoom); if (!inRoom) return;
    if (wk) {
      const T = wk.t1 - wk.t0, s = time - wk.t0; let d, v;
      if (time < wk.cutAt) { v = wk.speed; d = Math.min(v * s, wk.len * .8); }
      else { const left = wk.t1 - wk.cutAt, piece = Math.min(wk.len, wk.speed * (left - .33)); [d, v] = pace(s - (wk.cutAt - wk.t0) + .5, piece + wk.speed * .25, left + .5); d = wk.len - piece + Math.max(0, d - wk.speed * .25); }
      const u = clamp(d / wk.len); wk.way.getPointAt(u, L); wk.way.getTangentAt(Math.min(.999, Math.max(.001, u)), Rr); if (B.resolve && v > .02) { const x = L.x, z = L.z, k = Math.min(1, v / .6); B.resolve(L, .21); L.x = x + (L.x - x) * k; L.z = z + (L.z - z) * k; } A.pos.set(L.x, 0, L.z); let y = Math.atan2(Rr.x, Rr.z);
      y += turn(y, wk.to) * ease((s - T + .85) / .85); A.yaw = y; if (playing !== wk) { playing = wk; A.play(A.has('walk') ? 'walk' : P.rest, { fade: 0 }); }
      if (A.clip === 'walk') A.cur.speed = Math.max(.12, v * P.who.clips.walk.dur / (P.who.stride || 1.4));
      if (time > wk.t1 - .32 && playing === wk && A.clip === 'walk') { A.play(P.beats[0].clip, { fade: .42 }); P.beats[0].begun = true; }
      return;
    }
    let b = P.beats[P.beats.length - 1]; for (const q of P.beats) if (time < q.t1) { b = q; break; }
    const m = b.mark;
    if (playing !== b) {
      if (PUSHED.test(A.clip)) leaveCard(); playing = b;
      if (b.cut) { drop(); A.pos.set(m.x, 0, m.z); A.yaw = b.face + (b.sway || 0); A.play(b.clip, { fade: 0, at: b.in, speed: b.rate }); } // whatever he did in between, we did not see it
      else if (b.begun && A.clip === b.clip) A.cur.speed = b.rate; else A.play(b.clip, { fade: .4, speed: b.rate });
    } else if (A.done && A.clip === b.clip && P.who.clips[b.clip].once && b.then !== b.clip) A.play(b.then, { fade: .5 });
    A.pos.x += (m.x - A.pos.x) * (1 - Math.exp(-dt * 6)); A.pos.z += (m.z - A.pos.z) * (1 - Math.exp(-dt * 6)); if (!OWN_TURN.test(base(A.clip))) A.yaw += turn(A.yaw, b.face) * (1 - Math.exp(-dt * (b.shows ? 4 : 2.1))); // those turn on their own feet
    // His eyes and his arm go to what is really there. Clips in which eyes and hands are the acting are left alone.
    // Pointing: the eyes go first, then the arm of the clip; while that is out (clip.aim) the live arm brings it onto the picture itself, and it lets go again before the clip takes it home.
    const s = time - b.t0, ph = POINTS.test(A.clip) && A.cur ? A.cur.ph : -1, q = b.aim || AIM, d = ph >= 0 ? A.cur.speed / P.who.clips[A.clip].dur : 0, T = S.F.aim || S.F.pos; // d = phase that goes by in a second
    const sees = b.shows && (ph >= 0 ? ph > q[0] - .16 && ph < q[1] : s < 2.1), early = b.shows && ph >= 0 && ph <= q[0] - .16, aims = b.arm && b.shows && (ph >= 0 ? ph > q[0] - .12 * d && ph < q[1] - .22 * d : s > .25 && s < 2.1);
    if (A.look) A.look(sees ? T : early ? null : MEETS_EYES.test(base(A.clip)) || b.shows ? B.marks.players : null, sees ? 1 : .7, sees ? 8 : 4);
    if (A.point) { if (arm && !aims) { A.point(arm, null); arm = null; } if (aims) { arm = b.arm; A.point(arm, T, 1); } }
  };

  const watch = (dt, cut) => {
    A.bone(HEAD, raw.head, .92); raw.head.y += .07 * A.scale; A.bone(HANDS[0], raw.hands, .52); A.bone(HANDS[1], L, .52); // the higher hand is the one that is doing something
    if (Math.abs(raw.hands.y - L.y) < .08) raw.hands.lerp(L, .5); else if (L.y > raw.hands.y) raw.hands.copy(L);
    raw.body.copy(A.pos); if (A.clip && base(A.clip) === 'pace') { raw.body.x = raw.head.x; raw.body.z = raw.head.z; } const k = cut ? 1 : 1 - Math.exp(-dt * 4.2), kh = cut ? 1 : 1 - Math.exp(-dt * 3); S.head.lerp(raw.head, k); S.hands.lerp(raw.hands, kh); S.body.lerp(raw.body, cut ? 1 : 1 - Math.exp(-dt * 6));
    let b = P.beats[0]; for (const q of P.beats) if (time >= q.t0) b = q; S.face += turn(S.face, b.face) * (cut ? 1 : 1 - Math.exp(-dt * 1.4));
    // Which side of the line between him and the picture our cameras stand on: settled at the cut, the same for every kind of shot.
    if (cut) { const y = S.face + S.s * .6, x = S.body.x - S.F.pos.x, z = S.body.z - S.F.pos.z; S.l = b.arm ? (b.arm === 'r' ? 1 : -1) : z * Math.sin(y) - x * Math.cos(y) >= 0 ? 1 : -1; } // while he points: over that same shoulder, along the arm
  };

  const finish = () => {
    if (ended) return; ended = true; say(''); if (words) setTimeout(() => words.remove(), 300);
    if (keepFov) { camRef.fov = keepFov; camRef.updateProjectionMatrix(); }
    if (P && P.entry) P.entry.end(); if (A) { drop(); A.show(false); } if (card) { card.removeFromParent(); card.geometry.dispose(); card = null; } B.door.set(0, 0); B.door.day(0); B.show(false);
    veil.style.transition = 'opacity .7s ease-out'; onDone(); requestAnimationFrame(() => requestAnimationFrame(() => { veil.style.opacity = 0; })); setTimeout(() => veil.remove(), 1000);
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
      const T0 = P.open, close = P.passed + .1, w = ease((time - T0 + 2.0) / 1.5), go = ease((time - T0 + .75) / 1.7), back = ease((time - close) / 1.6), bye = ease((time - P.end + .15) / 1.2);
      const entry = P.entry, inside = time < P.end - .65;
      if (entry && inside) { /* the entrance has the door, see below */ } else if (inside) { B.door.set(go * (1 - back), w * 1.25 * (1 - ease((time - close - 1.4) / 1.2))); B.door.day(.045 * go * (1 - back)); } else { B.door.set(bye, ease((time - P.end + .65) / .8) * 1.25); B.door.day(bye); }
      if (!entry && !stirred && time > T0 - .4) { stirred = true; B.stir(1); }
      if (!lit && time > P.lit) { lit = true; D.show(targetKind, P.vague); }

      direct(dt); quiet(); A.update(dt); if (entry) entry.room(time, dt, inside); let shot = P.shots[P.shots.length - 1]; for (const s of P.shots) if (time < s.t1) { shot = s; break; }
      const cut = shot !== shotNow; shotNow = shot; watch(dt, cut); B.update(t, dt); if (cut) dodge(S, shot, o, B.inside);

      shot.fn(S, clamp((time - shot.t0) / (shot.t1 - shot.t0)), o);
      // A camera on a head, held by someone who breathes: centimetres, never a shake.
      o.pos.x += Math.sin(time * .71) * .006 + Math.sin(time * 1.13 + 2) * .003; o.pos.y += Math.sin(time * .93 + 1) * .005; o.look.y += Math.sin(time * .57 + 3) * .004;
      if (shot.name !== 'leave') B.inside(o.pos, .22);
      if (A.mesh.visible) { const dx = o.pos.x - raw.body.x, dz = o.pos.z - raw.body.z, d = Math.hypot(dx, dz) || .001, min = .58; if (d < min) { o.pos.x += dx / d * (min - d); o.pos.z += dz / d * (min - d); } }
      if (entry && shot.name !== 'leave') entry.clear(o.pos);
      eye.copy(o.pos).add(root); look.copy(o.look).add(root); camera.position.copy(eye); camera.up.set(0, 1, 0); camera.lookAt(look);
      const narrow = clamp(1.55 / camera.aspect, 1, 1.9); camera.fov = Math.atan(Math.tan(o.fov * PI / 360) * narrow) * 360 / PI; camera.updateProjectionMatrix(); camera.updateMatrixWorld();

      if (time < .8) veil.style.opacity = String(1 - ease(time / .8)); else { const k = ease((time - P.stop + .75) / .7); if (k > 0) veil.style.background = '#f5efe2'; veil.style.opacity = String(k); }
      if (lines.length) { const s = time - P.arrive; let now = ''; for (let i = 0; i < lines.length; i++) { const l = lines[i], stay = Math.min(i + 1 < lines.length ? lines[i + 1].at : 1e9, l.at + clamp(l.text.length * .065, 1.8, 6.5)); if (s >= l.at && s < stay && time < P.end) now = l.text; } say(now); }
      if (time >= P.stop) finish();
    },
  };
  return api;
}
