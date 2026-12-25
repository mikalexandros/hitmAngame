// THE FLOW. Who drives down 7th Avenue, and what happens to them on the way. No pictures here, only the plan; traffic.js shows it.
//
// The avenue is full of platoons: the cars that share a red light. Every light cycle a platoon moves on by one block. Once per cycle its next 48 seconds are
// driven through in advance, in tenths of a second, by drivers who each have their own patience, courage and habits, and the result is written down. The street
// then only reads it back, so a whole party sees the same traffic: a plan depends on nothing but the number of the cycle.
//
// Nothing may ever touch: before a car is moved, its new place is compared with everybody else's, the couriers of deliveries.js included; no room, no move.
// Platoons cannot meet either: each keeps between two walls that run down the avenue at the pace of the light (walls()). When a drive went wrong anyway
// (somebody missed the green, a zebra was not free in time) it is driven again with less excitement, and in the end as a plain march that cannot fail.
import { AVE, CYCLE } from '../layout.js';
import { rng } from '../kit.js';
import { SPEC, VEHICLES } from './coach.js';
import { FURNITURE } from './props.js';
import { HAILERS } from '../paths.js';
import { onRoad } from './deliveries.js';
import { LAXI_HABITS } from './laxi.js';

export const DT = .1, KEEP = 2, STEP = DT * KEEP, ROWS = Math.round(CYCLE / STEP) + 1, LAST = 12; // blocks 0..12, from far north to far south
const DAYS = 3600, STEPS = Math.round(CYCLE / DT), QUEUE = 48, WEST = -5.32, EAST = 4.32, LIVELY0 = 2, LIVELY1 = 9; // only these blocks can be seen from the square
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), smooth = (u) => u * u * (3 - 2 * u), wrapN = (n) => ((n % DAYS) + DAYS) % DAYS;
/** 0..1 out of up to three whole numbers, the same on every machine. */
export const hash = (a, b = 0, c = 0) => { let h = Math.imul(a ^ Math.imul(b + 1, 0x9e3779b1) ^ Math.imul(c + 7, 0x7f4a7c15), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
/** Bits of what a car shows. */
export const F = { BRAKE: 1, LEFT: 2, RIGHT: 4, FLASH: 8, REVERSE: 16, HAZARD: 32, FOLD: 64, LEAN: 128 };

/** Where the queue of block b stands: the stop line. 42nd Street (9) is wider, so its line lies further back. */
export const lineZ = (b) => b * 80 - 490.5 - (b === 9 ? 3.7 : 0);
const over = (b) => (b === 9 ? 27.7 : 19), nose = (b) => (b === 9 ? 1.7 : 3); // a tail this far past the line is off both zebras; the rudest nose stands this far over it
export const laneX = (l) => AVE.lanes[l], laneOf = (x) => (x < -2.5 ? 0 : x < 1.5 ? 1 : 2);
const PACE = 5.7, PULL = 1.7, OFF = .3;
/** How far the light lets the first car of a platoon get in c seconds. The last car of the platoon ahead stays in front of the same moving wall. */
const wave = (c) => { const t = c - OFF; if (t <= 0) return 0; const a = PACE / PULL; return t < a ? PULL * t * t / 2 : PACE * PACE / PULL / 2 + PACE * (t - a); };

/** Do two turned rectangles touch? (centre, heading, half length, half width) */
export function touch(ax, az, aw, al, ah, bx, bz, bw, bl, bh) {
  const dx = bx - ax, dz = bz - az, R = al + ah + bl + bh; if (Math.abs(dx) > R || Math.abs(dz) > R) return false;
  const as = Math.sin(aw), ac = Math.cos(aw), bs = Math.sin(bw), bc = Math.cos(bw), c = Math.abs(as * bs + ac * bc), s = Math.abs(as * bc - ac * bs);
  if (Math.abs(dx * as + dz * ac) >= al + bl * c + bh * s) return false; if (Math.abs(dx * ac - dz * as) >= ah + bh * c + bl * s) return false;
  if (Math.abs(dx * bs + dz * bc) >= bl + al * c + ah * s) return false; return Math.abs(dx * bc - dz * bs) < bh + ah * c + al * s;
}

// ───────────────────────── who is in it ─────────────────────────
const FOLK = ['man', 'man#1', 'man#2', 'man#3', 'man#4', 'man#7', 'man#9', 'man#10', 'man#12', 'man#13', 'man#14', 'man#15', 'man#22', 'man#26', 'man#27', 'man#28', 'man#29', 'woman', 'woman#1', 'woman#2', 'woman#3', 'woman#4', 'woman#5', 'woman#6', 'woman#7', 'woman#10', 'woman#11', 'woman#12', 'woman#13', 'woman#14', 'woman#23', 'woman#25'];
export const someone = (h) => FOLK[Math.min(FOLK.length - 1, Math.floor(h * FOLK.length))];
const platoons = new Map();
/** Platoon p: its cars in the order lane by lane, front to back, and the characters at the wheel. It never changes. */
export function platoon(p) {
  p = wrapN(p); let P = platoons.get(p); if (P) return P; const r = rng(77001 + p * 13), cars = [], loose = r() < .34; let bus = r() < .24;
  for (let lane = 0; lane < 3; lane++) {
    const room = loose ? 23 + r() * 11 : 32 + r() * 15; let at = .3 + r() * 1.1;
    for (let k = 0; k < 6; k++) {
      const h = r(); let key = h < .64 ? 'taxi' : h < .74 ? 'sedan' : h < .84 ? 'sedan2' : h < .92 ? 'suv' : h < .96 ? 'van' : 'van2'; if (bus && lane === 0 && k < 3 && r() < .5) { key = 'bus'; bus = false; }
      const S = SPEC[VEHICLES[key].shape]; if (at + S.len > room) break; const off = (r() - .5) * (key === 'bus' ? .10 : .34), calm = r(), i = cars.length;
      cars.push({ id: 100 + p * 32 + i, p, i, key, kind: VEHICLES[key].kind, shape: VEHICLES[key].shape, len: S.len, hw: S.hw, hl: S.len / 2, lane, off: key === 'bus' ? off - .12 : off, z0: -at - S.len / 2, seed: Math.floor(r() * 1e6), who: someone(r()), pass: r() < (key === 'taxi' ? .42 : .22) ? someone(r()) : null, calm, wild: 0,
        pace: key === 'bus' ? 6.3 + r() * .4 : 6.2 + r() * 1.2, pull: key === 'bus' ? 1.5 : key === 'van' || key === 'van2' ? 1.8 + r() * .5 : 1.9 + r() * 1.1, brake: 1.9 + r() * 1.2, tau: .30 + r() * .40, gap: .95 + r() * 1.0, lag: .12 + r() * .6, wait: 1.6 + calm * 5, wide: .85 + r() * .4, polite: r() < .62, open: r() < .34, quirk: r() });
      at += S.len + .95 + r() * 1.5 + (r() < .12 ? 1.8 : 0);
    }
  }
  if (hash(p >> 1, 5) < .5 === ((p & 1) === 0)) { // one Laxi in every two platoons: never more than three in sight
    const T = cars.filter((c) => c.key === 'taxi'), c = T[Math.floor(hash(p, 6) * T.length)]; if (c) Object.assign(c, { key: 'laxi', kind: 'laxi', wild: 1, pace: 7.4, pull: 3.1, brake: 3.1, tau: .22, gap: .62, lag: .04, wait: .7, wide: .62, polite: false, open: true, calm: 0 });
  }
  P = { p, cars, laxi: cars.find((c) => c.wild) || null }; if (platoons.size > 60) platoons.delete(platoons.keys().next().value); platoons.set(p, P); return P;
}
/** The car with this number, or null. */
export const carById = (id) => { if (!(id >= 100)) return null; const k = id - 100, P = platoon(Math.floor(k / 32)); return P.cars[k % 32] || null; };

// ───────────────────────── one drive ─────────────────────────
/** Is there room at the kerb to open a door and stand beside it? */
export function kerbFree(side, z) {
  if (side < 0 ? (z > 203 && z < 219) || (z > -231 && z < -217) : z > 204 && z < 220) return false; const x0 = side < 0 ? -8.9 : 5.4, x1 = side < 0 ? -6.3 : 7.9;
  for (let i = 0; i < FURNITURE.length; i++) { const f = FURNITURE[i], r = (f.r || .5) + .34; if (f.x > x0 - r && f.x < x1 + r && Math.abs(f.z - (z - .95)) < r + .25) return false; } return true;
}

class Sim {
  constructor(P, b, n, start, level, dice) {
    this.P = P; this.b = b; this.n = n; this.level = level; this.L = lineZ(b); this.M = lineZ(b + 1); this.D = this.M - this.L; this.prev = lineZ(b - 1); this.t0 = n * CYCLE; this.r = rng(31007 + P.p * 101 + b * 7 + dice * 3); this.acts = []; this.doors = []; this.tracks = []; this.eyes = []; this.evs = []; this.ext = []; this.nExt = 0; this.bad = null; this.mood = null; this.fares = 0; this.arms = [];
    if (level === 0 && b >= 3) for (const h of HAILERS) if (h.z > this.L + over(b) + 10 && h.z < this.M - 32 && kerbFree(h.side, h.z + .95)) this.arms.push({ h, E: null, wild: false });
    this.q = P.cars.map((c, i) => { const s = start[i]; return { i, c, x: s.x, z: s.z, v: s.v, yaw: 0, hl: c.hl, hw: c.hw, lane: laneOf(s.x), lat: null, rest: 0, lag: c.lag * (.4 + this.r() * 1.1), held: 0, honks: 0, cool: 1.5 + this.r() * 5, turn: 0, turnTill: 0, flash0: -9, flashN: 0, stop: null, cap: 99, push: 1, late: 0, special: false, wish: false, own: null, fold: 0, lean: 0, hazard: false, back: 0, pass: s.pass, a: 0, quiet: 0, ghost: 0, over: 0, stood: 0, keep: false, moving: 0 }; });
    this.o = this.q.slice();
  }
  front(q) { return q.z + q.hl; }
  tail(q) { return q.z - q.hl; }
  /** Glide sideways to x over D metres of road. */
  shift(q, x, D) { if (Math.abs(x - q.x) < .02) return; q.lat = { z0: q.z, D: Math.max(D, 1), x0: q.x, x1: x }; }
  blink(q, dir, c, T = 2.5) { q.turn = dir; q.turnTill = c + T; }
  flash(q, c, n = 2) { if (c - q.flash0 > q.flashN * .62 + .5) { q.flash0 = c; q.flashN = n; } }
  /** Something a driver does with hands and head. */
  say(q, clip, c, d = 0) { if (c < q.quiet) return; this.acts.push({ i: q.i, clip, t: this.t0 + c, d }); q.quiet = c + Math.max(d, 1.6); }
  /** a keeps looking at b. */
  eye(a, b, c0, c1) { this.eyes.push({ i: a.i, j: b.i, t0: this.t0 + c0, t1: this.t0 + c1 }); }
  door(q, d, c0, c1, k = -1) { this.doors.push({ i: q.i, d, t0: this.t0 + c0, t1: this.t0 + c1, k }); }
  track(T) { this.tracks.push({ id: this.P.p * 64 + this.b * 8 + this.tracks.length, n: this.n, ...T }); return this.tracks.length - 1; }
  honk(q, c, how = 2) {
    q.honks++; this.flash(q, c, how); const w = this.r(); if (q.c.calm > .75) this.say(q, w < .6 ? 'seatPalm' : 'seatWave', c); else if (q.honks === 1) this.say(q, w < .7 ? 'seatHonk' : 'seatPalm', c); else this.say(q, w < .34 ? 'seatFist' : w < .6 ? 'seatLeanOut' : w < .8 ? 'seatPalm' : 'seatHonk', c);
  }
  /** Is the strip round x free from `back` metres behind the tail to `ahead` metres before the nose? */
  room(q, x, back, ahead, all = true) {
    const z0 = this.tail(q) - back, z1 = this.front(q) + ahead, w = q.hw + .16;
    for (const j of this.q) { if (j === q) continue; const a = Math.min(j.x, j.lat ? j.lat.x1 : j.x) - j.hw - .14, e = Math.max(j.x, j.lat ? j.lat.x1 : j.x) + j.hw + .14; if (a < x + w && e > x - w && this.tail(j) < z1 && this.front(j) > z0) return false; }
    if (all) { const a = Math.min(x, q.x) - w, e = Math.max(x, q.x) + w; for (let i = 0; i < this.nExt; i++) { const j = this.ext[i]; if (j.x + j.hw > a && j.x - j.hw < e && j.z - j.hl < z1 + 6 && j.z + j.hl > z0 - 16) return false; } }
    return true;
  }
  /** Free metres before the nose and behind the tail on the line x, and how fast those two are. */
  look(q, x) {
    let ga = 999, gb = 999, va = 9, vb = 0; const w = q.hw + .14;
    for (const j of this.q) { if (j === q) continue; const a = Math.min(j.x, j.lat ? j.lat.x1 : j.x) - j.hw - .12, e = Math.max(j.x, j.lat ? j.lat.x1 : j.x) + j.hw + .12; if (a >= x + w || e <= x - w) continue; if (j.z > q.z) { const g = this.tail(j) - this.front(q); if (g < ga) { ga = g; va = j.v; } } else { const g = this.tail(q) - this.front(j); if (g < gb) { gb = g; vb = j.v; } } }
    this.ga = ga; this.gb = gb; this.va = va; this.vb = vb;
  }
  /** Metres of car already queueing in a lane. */
  load(l) { let s = 0; for (const j of this.q) if ((j.lat && Math.abs(j.lat.x1 - laneX(l)) < 1.4) || (!j.lat && j.lane === l)) s += j.hl * 2 + 2.1; return s; }
  /** Try to go over to lane l. bold 0..1 = how small a gap will do. */
  change(q, l, c, bold = 0, D = 0) {
    if (q.lat || l < 0 || l > 2 || l === q.lane && Math.abs(q.x - laneX(l)) < .6 || q.c.key === 'bus') return false; const x = laneX(l) + q.c.off, f = this.front(q); if (f > this.M - 13 || this.tail(q) < this.L + 4) return false; if (this.load(l) + q.hl * 2 > QUEUE - 3 && !q.own) return false;
    this.look(q, x); const w = this.vb - q.v; if (this.gb < 1.1 + (1 - bold) * 2.2 + Math.max(0, w) * (2 - bold) || this.ga < 3.2 + q.v * (.9 - bold * .5) || !this.room(q, x, .8, 2.5)) return false;
    const step = Math.abs(x - q.x), len = D || clamp((6.5 + q.v * 1.75) * q.c.wide * (step > 5 ? 1.55 : 1), 9, 24); this.shift(q, x, len); if (q.c.polite || this.r() < .4) this.blink(q, Math.sign(x - q.x), c, 2.2); q.lane = l; q.cool = 5 + this.r() * 6; q.wish = false; return true;
  }

  /** The nearest thing ahead on the strip this car is on, or is moving to. */
  ahead(q) {
    const w = q.hw + .12, xa = Math.min(q.x, q.lat ? q.lat.x1 : q.x) - w, xb = Math.max(q.x, q.lat ? q.lat.x1 : q.x) + w; let g = 999, v = 0, who = null;
    for (const j of this.q) {
      if (j === q || j.z <= q.z) continue; const t = j.hw + Math.abs(Math.sin(j.yaw)) * j.hl * .8 + .10, into = j.lat && j.z - j.lat.z0 > j.lat.D * .06, a = Math.min(j.x, into ? j.lat.x1 : j.x) - t, e = Math.max(j.x, into ? j.lat.x1 : j.x) + t;
      if (a >= xb || e <= xa) continue; const d = this.tail(j) - this.front(q); if (d < -1.6 && Math.abs(j.x - q.x) > q.hw + j.hw) continue; // side by side: the guard keeps them apart
      if (d < g) { g = d; v = j.v; who = j; }
    }
    for (let i = 0; i < this.nExt; i++) { const j = this.ext[i], side = Math.abs(Math.sin(j.yaw)), t = j.hw + side * j.hl + .16; if (j.z <= q.z || j.x - t >= xb || j.x + t <= xa) continue; const d = j.z - j.hl * (1 - side) - j.hw * side - this.front(q); if (d < g) { g = d; v = Math.max(0, j.v * Math.cos(j.yaw)); who = null; } }
    this.g = g; this.gv = v; this.gj = who;
  }
  hits(q, x, z, yaw) {
    const l = q.hl + .07, w = q.hw + .07; for (const j of this.q) if (j !== q && Math.abs(j.z - z) < q.hl + j.hl + 1.2 && Math.abs(j.x - x) < q.hw + j.hw + 1.6 && touch(x, z, yaw, l, w, j.x, j.z, j.yaw, j.hl, j.hw)) return true;
    for (let i = 0; i < this.nExt; i++) { const j = this.ext[i]; if (touch(x, z, yaw, l, w, j.x, j.z, j.yaw, j.hl, j.hw)) return true; } return false;
  }

  move(q, c) {
    const C = q.c, f = this.front(q), wall = this.prev + Math.min(this.L - this.prev, wave(c + 2.4)) + 3.4, slow = this.tail(q) < wall || c > 14 && this.tail(q) < this.L + over(this.b) + 1; // the light will not wait for this one
    this.ahead(q); let g = this.g, gv = this.gv; const j = this.gj, B = C.brake;
    // How fast they would like to go
    let top = Math.min(C.pace * q.push, q.cap), A = C.pull * (q.push > 1.05 ? 1.25 : 1); if (slow) { top = Math.max(top, 6.9); A = Math.max(A, 2.7); } if (q.lat) top = Math.min(top, 7.4);
    const toLine = this.M - f; if (c < 22 && toLine < 42 && toLine > .5 && g > toLine) top = Math.min(top, Math.max(1.35, toLine / Math.max(.9, 21.9 - c) * 1.18)); // nobody hurries towards a light that is about to change
    let a = q.v <= top ? A * (1 - Math.pow(q.v / Math.max(top, .1), 4)) : -Math.min(B, (q.v - top) * 1.8);
    const follow = (gap, v, s0, tau) => { const want = s0 + Math.max(0, q.v * tau + q.v * (q.v - v) / (2 * Math.sqrt(A * B))), r = want / Math.max(gap, .08); a = Math.min(a, A * (1 - r * r)); };
    if (g < 60) follow(g, gv, j && j.special ? Math.max(C.gap, 4.9 - (C.wild ? 1.2 : 0)) : C.gap, C.tau);
    const line = this.M - (C.wild && c > 26 ? -q.over : .35 + C.gap * .3); if (f < this.M + 6) follow(line - f + .15, 0, .15, .30);
    if (q.stop !== null) follow(q.stop - f + .15, 0, .15, .25);
    const lim = this.L + Math.max(7.2, wave(c) + 1.5) - f, most = (wave(c) + 1.5 > 7.2 ? Math.min(PACE, PULL * (c - OFF)) : 0) + Math.max(0, lim - .15) * 1.1; if (q.v > most) a = Math.min(a, (most - q.v) / .3); // the wall ahead
    if (c < q.late) a = Math.min(a, q.v > 0 ? -B : 0);
    a = clamp(a, -7.5, 4);
    // From a standstill nobody is off at once
    if (q.v < .04) { if (a > .1) { q.rest += DT; if (q.rest < q.lag && !slow) a = 0; } else a = 0; } else if (q.v > .6) { q.rest = 0; q.lag = C.lag * (.4 + ((C.seed >> 3) % 7) * .16); }
    let v = Math.max(0, q.v + a * DT); if (v < .05 && a < .12) v = 0; if (q.back > 0) v = 0;
    let z = q.z + (q.back > 0 ? -q.back : v) * DT, x = q.x, yaw = 0, done = false; if (lim < .02 && z > q.z) { z = q.z; v = Math.min(v, .5); }
    if (q.lat) { const T = q.lat, u = clamp((z - T.z0) / T.D); if (u >= 1) { x = T.x1; done = true; } else { x = T.x0 + (T.x1 - T.x0) * smooth(u); yaw = Math.atan((T.x1 - T.x0) * 6 * u * (1 - u) / T.D); } }
    if ((z !== q.z || yaw !== q.yaw) && this.hits(q, x, z, yaw)) { a = -B; v = 0; } else { q.x = x; q.z = z; q.yaw = yaw; if (done) q.lat = null; }
    q.a += ((v - q.v) / DT - q.a) * .5; q.v = q.back > 0 ? 0 : v; q.moving = q.back > 0 ? -q.back : v; q.stood = v < .05 && !q.back ? q.stood + DT : 0;
    // Patience
    const queueing = !j || c > 23 || !(j.special || j.held > 0 || c < 14 && j.stood > 1.2 && c > 2 + (this.L - this.tail(j)) * .1); q.cool -= DT;
    if (!queueing && q.v < .8 && this.g < 9) { q.held += DT; if (q.held > C.wait * (1 + q.honks * 1.2) && !q.own) { if (q.honks < 4) this.honk(q, c, C.calm < .4 ? 3 : 2); q.wish = true; if (q.cool > 1) q.cool = 1; } } else if (q.v > 1.5) q.held = 0;
    if (this.level < 2 && !q.lat && !q.own && q.cool <= 0 && c > 5 && c < 33) {
      const hurry = q.wish || C.wild || j && j.special; q.cool = .4;
      if ((q.v > 1.8 || hurry) && f > this.L + 24 && f < this.M - 24 && this.g < 26 && (q.v > .6 || this.g > 3.9 && q.v >= 0)) {
        const here = this.g, slowHere = this.gv; let best = 0, gain = hurry ? 2.5 : 7 + C.calm * 6; for (const d of [1, -1]) { const l = q.lane + d; if (l < 0 || l > 2) continue; this.look(q, laneX(l) + C.off); const k = Math.min(this.ga, 40) + this.va * 1.5 - here - slowHere * 1.5; if (k > gain) { gain = k; best = d; } }
        if (best && !this.change(q, q.lane + best, c, C.wild ? .9 : (1 - C.calm) * .5) && q.c.polite) this.blink(q, best, c, 1);
      }
    }
    // Not where they belong (they stood at the kerb, or squeezed in between): back into the lane
    if (!q.lat && !q.own && !q.keep && q.v > .8 && f < this.M - 10 && Math.abs(q.x - laneX(q.lane) - C.off) > .45 && this.room(q, laneX(q.lane) + C.off, 1, 2)) this.shift(q, laneX(q.lane) + C.off, 9);
    // Somebody comes over: the kind ones let them, now and then with a hand up
    if (j && j.lat && j.lat.z0 > q.z - 4 && Math.abs(j.x - q.x) > 1.2 && c > q.quiet && this.g < 7 && this.r() < .02) this.say(q, C.polite ? 'seatWave' : C.calm < .3 ? 'seatFist' : 'seatPalm', c);
  }
  bits(q, c) {
    let f = 0; if (q.a < -.55 || q.v < .05 && !q.special && !q.back) f |= F.BRAKE; if (q.special && q.v < .05 && !q.hazard && !q.turn) f |= F.BRAKE; if (c < q.turnTill) f |= q.turn > 0 ? F.LEFT : F.RIGHT; else q.turn = 0; if (q.lat && q.turn) q.turnTill = Math.max(q.turnTill, c + .2);
    const u = c - q.flash0; if (u >= 0 && u < q.flashN * .62 && u % .62 < .38) f |= F.FLASH; if (q.back) f |= F.REVERSE; if (q.hazard) f |= F.HAZARD; if (c < q.fold) f |= F.FOLD; if (c < q.lean) f |= F.LEAN; return f;
  }

  run() {
    const N = this.q.length, X = new Float32Array(N * ROWS), Z = new Float32Array(N * ROWS), W = new Float32Array(N * ROWS), V = new Float32Array(N * ROWS), B = new Uint8Array(N * ROWS), Le = lineZ(this.b) + over(this.b), M = this.M;
    if (this.level === 0) this.stage();
    for (let k = 0; k <= STEPS; k++) {
      const c = k * DT; if (k % KEEP === 0) { const h = k / KEEP; for (let i = 0; i < N; i++) { const q = this.q[i], e = i * ROWS + h; X[e] = q.x; Z[e] = q.z; W[e] = q.yaw; V[e] = q.moving || 0; B[e] = this.bits(q, c); } }
      if (k === STEPS) break;
      this.nExt = onRoad(this.t0 + c, this.ext); if (this.arms.length && k % 5 === 0) watch(this, c); for (const e of this.evs) if (!e.done) e.step(this, c);
      const o = this.o; for (let i = 1; i < N; i++) { const q = o[i]; let j = i - 1; while (j >= 0 && o[j].z < q.z) { o[j + 1] = o[j]; j--; } o[j + 1] = q; }
      for (let i = 0; i < N; i++) this.move(o[i], c);
      // The rules nobody may break
      const wall = this.prev + Math.min(this.L - this.prev, wave(c + DT)) + 2.5;
      for (const q of this.q) {
        if (this.tail(q) < wall) return this.fail('wall', q); if (c > 24.6 && c < 25 && this.tail(q) < Le) return this.fail('zebra', q); if (c > 24.8 && this.front(q) > M + nose(this.b + 1) + .2 && c < 44) return this.fail('nose', q);
        for (let i = 0; i < this.nExt; i++) { const j = this.ext[i]; if (touch(q.x, q.z, q.yaw, q.hl, q.hw, j.x, j.z, j.yaw, j.hl, j.hw)) return this.fail('courier', q); }
      }
    }
    const end = [];
    for (const q of this.q) { if (q.lat || q.v > (q.c.wild ? 3.4 : .3) || Math.abs(q.x - laneX(q.lane)) > .65 || !Number.isFinite(q.x + q.z + q.v) || q.special) return this.fail('end', q); if (this.tail(q) < M - QUEUE - .2 || this.front(q) > M + 7) return this.fail('queue', q); end.push({ x: q.x, z: q.z, v: q.v, pass: q.pass }); }
    return { X, Z, W, V, B, acts: this.acts, doors: this.doors, tracks: this.tracks, eyes: this.eyes, end };
  }
  fail(why, q) { this.bad = why + ' ' + q.i; return null; }

  /** What will happen on this block, if anything does. */
  stage() {
    const P = this.P, h = hash(P.p, this.b, 11), seen = this.b >= 3; if (!seen) return; const laxi = P.laxi && hash(P.p, this.b, 12) < .72, book = laxi ? LAXI_HABITS : HABITS; if (!laxi && h > .62) return;
    let sum = 0; for (const e of book) sum += e.w; for (let tries = 0; tries < 6; tries++) { let k = this.r() * sum; for (const e of book) if ((k -= e.w) <= 0) { if (e.go(this) !== false) return; break; } }
  }
}

/** Everybody one block on, in line, each a little after the one before. With distances that only grow it cannot go wrong. */
function march(P, b, n, start) {
  const N = P.cars.length, L = lineZ(b), M = lineZ(b + 1), full = M - L, ext = [], v = PACE, a = 1.5, ta = v / a, van = onRoad(n * CYCLE, ext), X = new Float32Array(N * ROWS), Z = new Float32Array(N * ROWS), W = new Float32Array(N * ROWS), V = new Float32Array(N * ROWS), B = new Uint8Array(N * ROWS), end = new Array(N), room = [M - .3, M - .3, M - .3], order = P.cars.map((_, i) => i).sort((p, q) => start[q].z - start[p].z);
  let late = 0; for (let i = 0; i < van; i++) if (ext[i].hl > 1.5 && ext[i].z > L && ext[i].z < L + 80) late = .7;
  for (const i of order) { // whoever stood over the line has less far to go, and those behind close up
    const s = start[i], hl = P.cars[i].hl, lane = laneOf(s.x), D = Math.min(full, room[lane] - hl - s.z), T = D / v + ta, wait = .35 + late + .08 * Math.max(0, L - s.z - hl); room[lane] = s.z + D - hl - .9;
    for (let h = 0; h < ROWS; h++) { const t = h * STEP - wait, e = i * ROWS + h; let d = 0, w = 0; if (t >= T) d = D; else if (t > 0) { if (t < ta) { d = a * t * t / 2; w = a * t; } else if (t < T - ta) { d = v * (t - ta / 2); w = v; } else { const r = T - t; d = D - a * r * r / 2; w = a * r; } } X[e] = s.x; Z[e] = s.z + d; V[e] = w; if (t <= 0 || t > T - ta) B[e] = F.BRAKE; }
    end[i] = { x: s.x, z: s.z + D, v: 0, pass: s.pass };
  }
  return { X, Z, W, V, B, acts: [], doors: [], tracks: [], eyes: [], end, march: true };
}

const plans = new Map();
/** Cycle n on block b: { p, b, n, X, Z, W, V, B (ROWS samples for every car), acts, doors, tracks, end }. Worked out when first asked for. */
export function plan(n, b) {
  n = wrapN(n); const key = n * 16 + b; let R = plans.get(key); if (R) return R; const P = platoon(n - b);
  const start = b <= LIVELY0 ? P.cars.map((c) => ({ x: laneX(c.lane) + c.off, z: lineZ(b) + c.z0, v: 0, pass: c.pass })) : plan(n - 1, b - 1).end;
  if (b >= LIVELY0 && b <= LIVELY1) for (let k = 0; k < 4 && !R; k++) R = new Sim(P, b, n, start, k < 2 ? 0 : k - 1, k).run(); // a story; another one; only driving; everyone keeps lane
  if (!R) R = march(P, b, n, start); R.pass0 = start.map((s) => s.pass); R.p = P.p; R.P = P; R.b = b; R.n = n; plans.set(key, R); return R;
}
/** Is it there already? The plan, or undefined. */
export const planned = (n, b) => plans.get(wrapN(n) * 16 + b);
/** One step of the work that is still missing for cycle n: true when there was something to do. */
export function prepare(n) {
  for (let k = 0; k <= LAST; k++) { let b = (k + 5) % (LAST + 1), m = n; if (planned(m, b)) continue; while (b > LIVELY0 && !planned(m - 1, b - 1)) { b--; m--; } plan(m, b); return true; } return false; // the square first
}
/** Forget what is over. now = the running cycle. */
export function tidy(now) { for (const [k, R] of plans) { const d = wrapN(now - R.n); if (d > 4 && d < DAYS - 3) plans.delete(k); } }
/** Where car i is s seconds into the plan. Fills o: x, z, yaw, v, bits. */
export function read(R, i, c, o) {
  const u = clamp(c, 0, CYCLE - 1e-4) / STEP, k = Math.min(ROWS - 2, Math.floor(u)), f = u - k, e = i * ROWS + k, X = R.X, Z = R.Z, Q = STEP; // through the samples with the speeds as slopes, so nothing ever jerks
  const z0 = Z[e], z1 = Z[e + 1], v0 = R.V[e], v1 = R.V[e + 1], f2 = f * f, f3 = f2 * f; let z = (2 * f3 - 3 * f2 + 1) * z0 + (f3 - 2 * f2 + f) * Q * v0 + (3 * f2 - 2 * f3) * z1 + (f3 - f2) * Q * v1; const lo = Math.min(z0, z1), hi = Math.max(z0, z1); if (z < lo) z = lo; else if (z > hi) z = hi;
  o.z = z; o.x = X[e] + (X[e + 1] - X[e]) * f; o.yaw = R.W[e] + (R.W[e + 1] - R.W[e]) * f; o.v = R.V[e] + (R.V[e + 1] - R.V[e]) * f; o.bits = R.B[e]; return o;
}

// ───────────────────────── what can happen ─────────────────────────
export const DWELL = { board: 4.6, drop: 5.4 }; // seconds a cab stands for somebody getting in, getting out
const pick = (S, ok) => { const L = S.q.filter(ok); return L.length ? L[Math.floor(S.r() * L.length)] : null; };
/** A free piece of kerb somewhere between the zebra and the tail of the next queue. */
const kerb = (S, side) => { for (let i = 0; i < 12; i++) { const z = S.L + over(S.b) + 8 + S.r() * (S.D - over(S.b) - 8 - 34); if (kerbFree(side, z)) return z; } return null; };

/**
 * A cab and somebody at the kerb. how: { q, side, z, hail: somebody of HAILERS (they get in) | drop: the passenger gets out, rude: 0..1, early: the door is open before it stands,
 * past: metres it overshoots and backs up again (fast: at what speed), open: seconds it drives with the door open, jilt: leaves without them, askew: stops slantwise, wave, hold }.
 * Returns the event. Its phase: 0 on the way, 1 standing, 2 wants to leave, 3 gone.
 */
export function fare(S, how) {
  const { q, side, z } = how; if (how.drop && !q.pass || how.hail && q.pass) return null; const x = (side < 0 ? WEST : EAST), lane = side < 0 ? 0 : 2, d = side < 0 ? 2 : 1, rude = how.rude || 0, past = how.past || 0, goal = z + past, E = { phase: 0, done: false, t: 0, k: -1, in: false, stale: 0, need: 0, hail: how.hail || null, q }; q.own = E;
  E.quit = () => { E.done = true; E.phase = 3; if (q.own === E) q.own = null; q.stop = null; q.special = false; q.back = 0; };
  const meet = (c, lead) => { // the two of them: written down for traffic.js
    const h = how.hail, base = { i: q.i, s: side, d, who: q.pass || q.c.who, t: S.t0 + c + lead, hail: h ? { x: h.x, z: h.z } : null, seed: Math.floor(S.r() * 1e6) };
    if (how.jilt) { E.k = S.track({ ...base, type: 'jilt' }); E.need = lead + 1.2 + S.r() * .7; return; }
    E.k = S.track({ ...base, type: how.drop ? 'drop' : 'board' }); const open = how.drop ? .30 : .45, shut = how.drop ? 3.2 : 3.0, stay = how.drop ? DWELL.drop : DWELL.board;
    S.door(q, d, how.early ? c : c + lead + open, c + lead + (how.open ? stay + how.open : shut), how.early ? -1 : E.k); E.need = lead + stay * (how.hold || 1) - (how.open ? 1.2 : 0); q.pass = how.drop ? null : 'guest';
  };
  E.step = (S, c) => {
    if (E.phase === 0) {
      const f = S.front(q), left = goal - q.z; if (left < 46) q.stop = goal + q.hl; if (left < 26 && !rude) S.blink(q, side < 0 ? -1 : 1, c, .6);
      if (c > 28 || left < -3) { E.quit(); return; }
      if (q.lane !== lane && !q.lat) { if (f > S.L + over(S.b) - 6 && left < 46) S.change(q, rude > .6 && S.room(q, laneX(lane), 1.5, 4) ? lane : q.lane + (lane > q.lane ? 1 : -1), c, .4 + rude * .6, rude > .6 ? clamp(left - 9, 11, 20) : 0); if (left < 6 && q.lane !== lane) { E.quit(); return; } }
      else if (!q.lat && !E.in && left < 13 && left > 3.5) { E.in = true; S.shift(q, x, how.askew ? left / .70 : Math.max(6, left - .7)); }
      else if (!q.lat && !E.in && left <= 3.5) { E.quit(); return; } // still changing lanes when it should have pulled over: too late, drive on
      if (how.early && E.in && left < 3.2 && E.k < 0 && !past) meet(c, .5 + left * .45); // the door swings before the wheels are still
      if (q.v < .05 && E.in && Math.abs(left) < 2.2 && (how.askew || !q.lat)) { E.phase = past ? .5 : 1; E.t = c; q.special = true; if (!past && E.k < 0) meet(c, .1); }
      else if (q.v < .05 && E.in && c > 12) { E.stale += DT; if (E.stale > 4) E.quit(); }
    } else if (E.phase === .5) { // too far: back they go, if there is room
      if (c - E.t < .7) return; if (q.z > z + .04 && c - E.t < 9 && S.room(q, q.x, 2.4, 0, false)) { q.back = Math.min(how.fast || 1.8, .4 + (q.z - z) * .9); return; }
      if (q.z <= z + .5) { q.back = 0; E.phase = 1; E.t = c; meet(c, .3); } else { q.back = 0; if (c - E.t > 9) { E.phase = 2; E.t = c; } }
    } else if (E.phase === 1) { q.stop = S.front(q); if (c - E.t > E.need) { E.phase = 2; E.t = c; } }
    else if (E.phase === 2) {
      if (q.lat) { q.stop = null; q.special = false; return; } // slantwise: straighten out first
      const to = laneX(lane) + q.c.off, free = S.room(q, to, rude > .5 ? 1.2 : 5, 2.5); S.blink(q, side < 0 ? 1 : -1, c, .5); if (!free && !(c > 36 && S.room(q, to, .6, 1.5))) { if (q.v < .05) { q.stop = S.front(q); q.special = true; } return; }
      S.shift(q, to, 8); E.phase = 2.5; q.stop = null; q.special = false; if (how.wave) S.say(q, 'seatWave', c);
    } else if (!q.lat) E.quit();
  };
  S.evs.push(E); return E;
}
/** Somebody has an arm up. Whoever drives an empty cab sees it, each in their own way; a Laxi sees it first, and does not care who was called. */
function watch(S, c) {
  if (S.fares >= 2 || c < 3 || c > 23) return; const T = S.t0 + c;
  for (let i = 0; i < S.arms.length; i++) {
    const A = S.arms[i], h = A.h; if (A.wild || !h.up(T) || !h.up(T + 5)) continue; const z = h.z + .95; let best = null, far = 99;
    for (const q of S.q) { const d = z - q.z; if (q.c.kind !== 'taxi' && !q.c.wild || q.pass || q.own || q.lat || q.v < 1 || d < 13 || d > 46) continue; if (A.E && !q.c.wild) continue; const fit = d + (q.c.wild ? -60 : Math.abs(q.lane - (h.side < 0 ? 0 : 2)) * 9 + hash(q.c.seed, S.n, i) * 14); if (!q.c.wild && hash(q.c.seed, S.n, i + 40) > .8) continue; if (fit < far) { far = fit; best = q; } }
    if (!best) continue; const w = best.c.wild, m = S.mood || {}, r = S.r();
    if (w && A.E && A.E.phase === 0) { const k = A.E.q; A.E.quit(); k.push = 1; S.flash(k, c, 3); k.quiet = 0; S.say(k, r < .5 ? 'seatFist' : 'seatPalm', c + .5); } else if (w && A.E) continue; // stolen from under a yellow nose
    const E = fare(S, { q: best, side: h.side, z, hail: h, rude: w ? 1 : m.rude ?? (r < .25 ? .7 : 0), past: m.past || 0, fast: m.fast, early: m.early, open: m.open, askew: m.askew, jilt: m.jilt, wave: !w && r > .6 }); if (!E) continue;
    A.E = E; A.wild = !!w; if (!w || S.fares === 0) S.fares++; if (w) best.push = 1.25; S.mood = null;
  }
}
const sideOf = (S, q) => (q.lane === 0 ? -1 : q.lane === 2 ? 1 : S.r() < .5 ? -1 : 1);
/** Somebody gets out, wherever there is room. */
export const letOut = (S, o) => { const q = o.q || pick(S, (k) => k.c.key === 'taxi' && k.pass && !k.own && S.tail(k) < S.L - 4); if (!q || !q.pass) return false; const side = sideOf(S, q), z = kerb(S, side); return z !== null && !!fare(S, { ...o, drop: true, q, side, z }); };
const mood = (m) => (S) => { S.mood = m(S); return true; };
/** A plain event: step(S, c) until it returns true. */
export const event = (S, step) => { const e = { done: false, step: (s, c) => { if (step(s, c)) e.done = true; } }; S.evs.push(e); return e; };
/** Nobody on a bicycle passes the place beside this car between two moments. */
export function quietBeside(S, x, z, c0, c1) { const e = []; for (let c = c0; c <= c1; c += .5) { const n = onRoad(S.t0 + c, e); for (let i = 0; i < n; i++) if (Math.abs(e[i].x - x) < 1.3 && Math.abs(e[i].z - z) < 5) return false; } return true; }
/** The two standing side by side at the light, windows towards each other: [the one on the right, the one on the left]. */
export function pairs(S) { const out = []; for (const a of S.q) for (const b of S.q) if (b.x - a.x > 2.6 && b.x - a.x < 5.4 && Math.abs(b.z - a.z) < 1.9 && a.stood > 1.5 && b.stood > 1.5 && !a.own && !b.own && a.c.key !== 'bus' && b.c.key !== 'bus') out.push([a, b]); return out; }

const HABITS = [
  { name: 'overshoots', w: 2.4, go: mood((S) => ({ past: 5 + S.r() * 4, rude: .3 })) },
  { name: 'dives for the kerb', w: 2.4, go: mood(() => ({ rude: .9 })) },
  { name: 'changes their mind', w: 1, go: mood(() => ({ jilt: true })) },
  { name: 'drop', w: 6, go: (S) => letOut(S, { wave: S.r() < .5, hold: 1 + S.r() * .3, rude: S.r() < .3 ? .8 : 0 }) },
  { name: 'two at once', w: 1.4, go: (S) => { if (!letOut(S, {})) return false; letOut(S, {}); return true; } },
  { name: 'double parked', w: 3, go: (S) => { // a van that is only here for a minute
    const q = pick(S, (k) => (k.c.shape === 'van' || k.c.shape === 'suv' || k.c.kind === 'sedan') && k.lane !== 1); if (!q) return false; const side = q.lane === 0 ? -1 : 1, z = kerb(S, side); if (z === null) return false; const x = side < 0 ? WEST + .12 : EAST - .12, T = 9 + S.r() * 9; let t = -1; q.own = {};
    event(S, (s, c) => { const left = z - q.z; if (t < 0) { if (left < 40) q.stop = z + q.hl; if (left < 22) q.hazard = true; if (!q.in && !q.lat && left < 12 && left > 3) { q.in = true; s.shift(q, x, left - .6); } if (q.v < .05 && !q.lat && q.in) { t = c; q.special = true; s.say(q, 'seatPhone', c, T); } if (c > 28 && t < 0) { q.stop = null; q.hazard = false; q.own = null; return true; } return false; }
      if (c - t < T) return false; q.hazard = false; s.blink(q, -side, c, .5); if (!q.out && s.room(q, laneX(q.lane) + q.c.off, 4, 2.5)) { q.out = true; q.stop = null; q.special = false; s.shift(q, laneX(q.lane) + q.c.off, 8); } if (q.out && !q.lat) { q.own = null; return true; } return false; }); return true; } },
  { name: 'asleep at green', w: 3, go: (S) => { // the light has been green for a while
    const q = pick(S, (k) => S.front(k) > S.L - 3 && S.load(k.lane) < 37 && !k.c.wild); if (!q) return false; const T = 2.6 + S.r() * 2; q.late = T; q.own = {}; S.say(q, S.r() < .6 ? 'seatPhone' : 'seatWait', 0, T - .4); event(S, (s, c) => { if (c < T) { q.stood = 2; q.held = 1; return false; } q.own = null; q.push = 1.25; q.quiet = 0; s.say(q, s.r() < .5 ? 'seatPalm' : 'seatWave', c + .2); return true; }); return true; } },
  { name: 'learner', w: 2, go: (S) => { // one gentle hop, one more, and then the third gear
    const q = pick(S, (k) => S.load(k.lane) < 34 && k.c.kind === 'sedan' && !k.pass); if (!q) return false; q.own = {}; q.cap = 4.6; q.lag = .9; event(S, (s, c) => { if (q.v > .5 && c < 9) q.cap = 2.2 + 2.6 * Math.max(0, Math.sin(c * 2.1)); else if (c >= 9) q.cap = 4.6 + (c > 13 ? 1 : 0); if (c > 20) { q.cap = 99; q.own = null; return true; } return false; }); return true; } },
  { name: 'in a hurry', w: 4, go: (S) => { // weaves from gap to gap, thanks to nobody
    const q = pick(S, (k) => k.c.key !== 'bus' && !k.c.wild && S.front(k) < S.L - 6); if (!q) return false; let n = 0, next = 6; q.push = 1.35; q.lag = .05; event(S, (s, c) => { if (c > next && c < 27 && !q.lat) { s.ahead(q); if (s.g < 14 && c > q.quiet) { s.flash(q, c, 2); if (s.r() < .5) s.say(q, s.r() < .5 ? 'seatPalm' : 'seatFist', c); } q.wish = true; q.cool = 0; next = c + 1.2; if (q.held > 1) n++; } return c > 27; }); return true; } },
  { name: 'after you', w: 3, go: (S) => { // one wants to come over; the first will not have it, the next one waves
    const q = pick(S, (k) => k.c.key !== 'bus' && k.lane !== 1 && !k.c.wild); if (!q) return false; let t = -1, host = null; q.own = {}; event(S, (s, c) => {
      if (t < 0) { if (s.front(q) > s.L + 26 && c > 6) { t = c; s.blink(q, q.lane === 0 ? 1 : -1, c, 9); } if (c > 24) { q.own = null; return true; } return false; }
      if (q.lane === 1) { if (!q.lat) { s.say(q, 'seatWave', c); if (host) host.cap = 99; q.own = null; return true; } return false; } q.cap = 3.4; if (!host) { let g = 99; for (const k of s.q) if (k.lane === 1 && !k.lat && k.z < q.z && q.z - k.z < g) { g = q.z - k.z; host = k; } if (host) { if (host.c.polite) s.say(host, 'seatWave', c); else { s.flash(host, c, 2); s.say(host, 'seatPalm', c); } } }
      if (host && c - t > (host.c.polite ? .4 : 2.4)) host.cap = 2.4; s.change(q, 1, c, .5); if (c - t > 8) { if (host) host.cap = 99; q.cap = 99; q.own = null; return true; } return false; }); const R = q; event(S, (s, c) => { if (!R.own) { R.cap = 99; return true; } return false; }); return true; } },
  { name: 'words at the light', w: 4, go: (S) => { const cross = S.r() < .55; let T = null, next = 0, who = 0; event(S, (s, c) => { // window to window
    if (!T) { if (c < 24) return false; const L = pairs(s); if (!L.length) return c > 34; T = L[Math.floor(s.r() * L.length)]; s.eye(T[0], T[1], c, 43.5); s.eye(T[1], T[0], c + .3, 43.5); for (const q of T) { q.lean = 44; q.own = q; } next = c + .5; }
    if (c > 43.5) { for (const q of T) q.own = null; return true; } if (c > next) { const q = T[who]; q.quiet = 0; s.say(q, cross ? ['seatFist', 'seatPalm', 'seatLeanOut', 'seatPalm'][Math.floor(s.r() * 4)] : ['seatWave', 'seatPalm', 'seatWave', 'seatLeanOut'][Math.floor(s.r() * 4)], c); if (cross && s.r() < .25) s.flash(T[1 - who], c + .3, 1); who = 1 - who; next = c + 1.5 + s.r() * 1.8; } return false; }); return true; } },
  { name: 'gets out to look', w: 3, go: (S) => stretchLegs(S, 1) },
  { name: 'lost', w: 2.5, go: (S) => { // left? right? straight on after all
    const q = pick(S, (k) => k.c.key !== 'bus' && k.c.key !== 'taxi' && !k.c.wild); if (!q) return false; let next = 7, d = S.r() < .5 ? 1 : -1; event(S, (s, c) => { if (c > 6 && c < 21) { q.cap = 3.9; if (c > next) { s.blink(q, d, c, 1.5); d = -d; next = c + 2.2 + s.r() * 2; if (s.r() < .5) s.say(q, 'seatLookBack', c); } } if (c > 21) { q.cap = 99; return true; } return false; }); return true; } },
  { name: 'all those screens', w: 2.5, go: (S) => { const q = pick(S, (k) => !k.c.wild && k.c.key !== 'bus'); if (!q) return false; const t = 8 + S.r() * 4; event(S, (s, c) => { if (c < t) return false; q.cap = 2.6; q.lean = c + .2; if (c > t + 4.5) { q.cap = 99; q.push = 1.2; return true; } return false; }); return true; } },
  { name: 'brakes for nothing', w: 3, go: (S) => { const q = pick(S, (k) => !k.c.wild); if (!q) return false; const t = 9 + S.r() * 5, T = .7 + S.r() * .8; event(S, (s, c) => { if (c < t || q.lat) return c > 20; if (!q.tap) { q.tap = c; } q.cap = .6; for (const k of s.q) if (k !== q && k.lane === q.lane && k.z < q.z && q.z - k.z < 14 && c > k.quiet && s.r() < .10) { s.flash(k, c, 1); s.say(k, 'seatPalm', c); } if (c > q.tap + T) { q.cap = 99; s.say(q, 'seatWave', c); return true; } return false; }); return true; } },
  { name: 'horn for a friend', w: 1.6, go: (S) => { const q = pick(S, (k) => k.c.open && !k.c.wild); if (!q) return false; const t = 6 + S.r() * 9; event(S, (s, c) => { if (c < t) return false; s.flash(q, c, 2); s.say(q, 'seatWave', c); return true; }); return true; } },
  { name: 'eyes on the phone', w: 2.4, go: (S) => { // drifts a little out of the middle, then remembers
    const q = pick(S, (k) => k.c.key !== 'bus' && !k.c.wild && S.front(k) < S.L); if (!q) return false; let u = 0; const t = 7 + S.r() * 4, d = S.r() < .5 ? 1 : -1; event(S, (s, c) => { if (c < t) return false; if (u === 0 && !q.lat && !q.own) { s.say(q, 'seatPhone', c, 4); s.shift(q, laneX(q.lane) + d * .42, 13); q.own = {}; u = 1; } else if (u === 1 && !q.lat) { s.shift(q, laneX(q.lane) + q.c.off, 6); q.quiet = 0; s.say(q, 'seatPalm', c); u = 2; } else if (u === 2 && !q.lat) { q.own = null; return true; } return u === 0 && c > 20; }); return true; } },
  { name: 'convoy', w: 1.6, go: (S) => { const l = Math.floor(S.r() * 3), L = S.q.filter((q) => q.lane === l && q.c.key !== 'bus'); if (L.length < 3) return false; event(S, (s, c) => { if (c < 1) return false; for (const q of L) { q.hazard = c < 45; if (c > 26 && c < 40 && c > q.quiet && s.r() < .01) { s.flash(q, c, 2); s.say(q, 'seatWave', c); } } return c > 45; }); return true; } }, // three or more who belong together, hazards on, waving
];
/** While everything stands somebody opens the door, gets out and looks over the roofs at what is keeping them. */
export function stretchLegs(S, from = 0) {
  event(S, (s, c) => { if (c < 24.5) return false; if (c > 31) return true; const q = pick(s, (k) => k.stood > 1.5 && !k.own && k.c.shape !== 'bus' && k.c.shape !== 'van' && s.M - s.front(k) > from * 6 && k.lane < 2); if (!q) return false; const end = c + 9 + s.r() * 4; if (!quietBeside(s, q.x + 1.5, q.z, c, end + 1)) return true;
    q.own = {}; q.special = true; const k = s.track({ type: 'driver', i: q.i, s: 1, d: 0, who: q.c.who, t: s.t0 + c + .3, end: s.t0 + end, x: q.x, z: q.z, seed: Math.floor(s.r() * 1e6) }); s.door(q, 0, c + .2, end - 1.0, k); event(s, (w, u) => { if (u < end + .4) { q.stop = w.front(q); return false; } q.special = false; q.stop = null; q.own = null; return true; }); return true; }); return true;
}
