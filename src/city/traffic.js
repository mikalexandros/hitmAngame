// TRAFFIC. 7th Avenue and the cars parked round it.
//
//   (what they make of YOU at the wheel or in the road: `feel`, `react` and `way` below. It differs from screen to screen; where a car is meant to be does not.)
//   coach.js   the vehicles themselves          flow.js   who drives, and what happens on the way (the same for everybody in a party)
//   laxi.js    the other taxi company           here      what each screen adds: braking for people, waiting, honking, springs, doors, windows, faces
//
// flow.js knows for every car where it should be at any moment. A car that is held up here (by you, by somebody in the road, by a car you left in the way)
// falls behind that plan by some seconds, its `lag`; those behind it stop too; and when the road is free it catches up by driving a little faster.
//
// ctx.traffic = {
//   cars              everything on wheels, live: { id, kind, x, z, yaw, v, len, hw, moves, parked }
//   nearest(x, z, r)  the nearest one you could drive, or null          claim(id) / pose(id, o) / release(id)   lend, move, give back
//   people(t, push)   whoever sits in the cars close by, and whoever gets in or out
// }
import * as THREE from 'three';
import { PAL, paint } from '../style.js';
import { Builder, rng } from '../kit.js';
import { STREETS, FAR_Z, CYCLE, groundY, westLine, eastLine } from '../layout.js';
import { PEOPLE } from '../people.js';
import { SPEC, VEHICLES, glowPatch, steeringWheel, wheelUnit } from './coach.js';
import { F, LAST, carById, hash, laneX, lineZ, planned, platoon, prepare, read, someone, tidy, touch } from './flow.js';
import { LAXI } from './laxi.js';

const PI = Math.PI, TAU = PI * 2, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, DAYS = 3600, wrapN = (n) => ((n % DAYS) + DAYS) % DAYS;
const KINDS = { ...VEHICLES, laxi: LAXI }, ORDER = ['taxi', 'sedan', 'sedan2', 'suv', 'van', 'van2', 'bus', 'laxi']; // happenings.js and play.js borrow the first seven by number: near, far, near, far ...
const OUTSIDE = new Set(['seatFist', 'seatWave', 'seatLeanOut']); // these need an open window
const PLAIN = /^(man|woman)(#\d+)?$/, known = (who) => (PEOPLE[who] ? who : 'man'), clipsOf = (who) => PEOPLE[known(who)].clips;

/** One car on this screen. The first nine fields are for everybody (ctx.traffic.cars), the next ones for whoever drives it. */
class Car {
  constructor(id, key, c, seed) {
    const K = KINDS[key], S = SPEC[K.shape]; this.id = id; this.kind = K.kind; this.x = this.z = this.y = this.yaw = this.v = 0; this.len = S.len; this.hw = S.hw; this.moves = !!c; this.parked = !c;
    this.wheelbase = S.wheelbase; this.front = S.front; this.seat = S.seat; this.eye = S.eye; this.hl = S.len / 2; this.horn = false;
    this.key = key; this.S = S; this.c = c; this.seed = seed; this.claimed = this.loose = false; this.left = 0; this.box = null; this.home = null; this.on = false; this.fresh = true;
    this.lag = 0; this.vv = 0; this.off = this.off0 = this.offT = 0; this.offU = 1; this.offD = 8; this.blocked = 0; this.honkAt = 0; this.horns = 0; this.hornTill = -9; this.hornFrom = -9; this.angry = false;
    this.rx = this.rz = this.ryaw = this.rv = 0; this.bits = 0; this.R = null; this.e = 0; this.px = this.pz = this.pyaw = this.pv = 0;
    this.spin = 0; this.steer = 0; this.acc = 0; this.pitch = 0; this.roll = 0; this.brake = 0; this.doors = new Float32Array(3); this.win = c && c.open ? 1 : 0; this.fold = 0; this.still = 0; this.near = false; this.dist = 99; this.pose = { brake: 0, door: 0 };
    this.guest = null; this.empty = false; this.away = false; this.passSide = -1; this.actClip = null; this.actT = -99; this.man = null; this.mate = null;
    this.ac = 0; this.mood = 0; this.slow = 0; this.near0 = 9; this.evAt = -9; this.then = null; this.thenT = 0; this.eyeOn = null; this.eyeTill = -9; this.sig = 0; this.flashTill = -9; this.waitTill = -9; this.tail = -9; this.tap = -9; this.jx = this.jv = this.jt = 0; this.jTill = -9; this.pass = null; this.ask = -9; this.askX = 0; this.backTill = -9; this.backs = 0; this.held = null; this.nice = 0; this.pv2 = this.rv2 = 0; this.dec = 0; this.lastV = 0;
  }
  get odd() { return this.claimed || this.loose || this.lag > .05 || this.offU < 1 || Math.abs(this.jx) > .01 || Math.abs(this.offT) > .01; }
}

export function build(ctx) {
  const { scene, low, collide, movers, paintMat } = ctx, hazards = ctx.hazards || (ctx.hazards = []);
  const NEAR = low ? 26 : 42, CLOSE = low ? 14 : 27, CLOSE_MAX = low ? 5 : 16, LIVE = 95; // whole and detailed; in pieces, with people; reacting to its surroundings
  const act = [], parked = [], cars = [], byId = new Map(), close = [];

  // ───────────────────────── parked cars ─────────────────────────
  // They stand where they always stood: the dice are thrown in the same order as when the avenue was dealt from them too.
  {
    const rnd = rng(4207), car = () => { const r = rnd(); return r < .69 ? 'taxi' : r < .83 ? (r < .76 ? 'sedan' : 'sedan2') : r < .89 ? 'suv' : r < .945 ? 'van' : 'van2'; }, fill = [.96, .94, .92, .88, .84, .76, .66];
    for (let lane = 0; lane < 3; lane++) for (let k = 0; k < Math.round(FAR_Z * 2 / 80); k++) for (let i = 0; i < 7; i++) { const roll = rnd(), bus = rnd() < .13; if (roll > fill[i]) continue; const big = lane === 0 && bus && i < 6; if (!big) rnd(); rnd(); rnd(); if (big) i++; }
    for (const st of STREETS) for (const side of [-1, 1]) {
      if (st.n === 48 && side < 0) continue; const z = st.z + side * (st.road - 1.18), chance = side > 0 ? .74 : .46;
      const spot = (x) => {
        if (rnd() > chance || (st.n === 43 && side < 0 && Math.abs(x - 66) < 3.95)) return; // steam stack stands here
        const key = car(), px = x + (rnd() - .5) * .5, pz = z + (rnd() - .5) * .14, yaw = (st.n === 42 ? side : st.n % 2 ? -1 : 1) * PI / 2; // even streets run east, odd streets west; two-way 42nd: south kerb east, north kerb west
        parked.push({ key, x: px, z: pz, yaw });
      };
      for (let x = Math.min(-62, westLine(st.z) - 4) - 4; x >= -88; x -= 6.5) spot(x); for (let x = Math.max(62, eastLine(st.z) + 4) + 4; x <= 92; x += 6.5) spot(x);
    }
    const cabs = parked.filter((p) => p.key === 'taxi'); for (const i of [3, 11, 20]) if (cabs[i]) cabs[i].key = 'laxi';
    for (let i = 0; i < parked.length; i++) { const p = parked[i], c = new Car(i + 1, p.key, null, i * 37 + 5); c.x = p.x; c.z = p.z; c.yaw = p.yaw; c.home = p; c.on = true; parked[i] = c; byId.set(c.id, c); stand(c); }
  }
  /** A parked car is part of the walls, until somebody drives off with it. */
  function stand(c) { collide.box(c.x, c.z, c.hw * 2, c.len, c.yaw); const L = collide.cells.get(Math.floor(c.x / collide.S) * 4096 + Math.floor(c.z / collide.S)); c.box = L ? L[L.length - 1] : null; }
  function lift(c) { if (!c.box) return; const i = Math.floor(c.x / collide.S), j = Math.floor(c.z / collide.S); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const L = collide.cells.get(a * 4096 + b), k = L ? L.indexOf(c.box) : -1; if (k >= 0) L.splice(k, 1); } c.box = null; }

  // ───────────────────────── the garage ─────────────────────────
  const mesh = (geo, cap, name = 'traffic', mat = paintMat, shadow = true) => { const m = new THREE.InstancedMesh(geo, mat, cap); m.name = name; m.castShadow = m.receiveShadow = shadow; m.frustumCulled = false; m.count = 0; m.visible = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m; };
  const join = (...L) => { const b = new Builder(); for (const q of L) { if (!q) continue; for (const k of ['P', 'N', 'C', 'F']) { const a = q[k].out(); b[k].need(a.length); b[k].a.set(a, b[k].n); b[k].n += a.length; } const I = q.I.out(), base = b.count; b.I.need(I.length); for (let i = 0; i < I.length; i++) b.I.a[b.I.n++] = I[i] + base; b.count += q.count; } return b; };
  const all = [], G = {}, clear = paint(); clear.transparent = true; clear.opacity = .40; clear.depthWrite = false;
  for (const key of ORDER) { const g = G[key] = { whole: [false, true].map((lo) => mesh(KINDS[key].make(lo).geometry(), lo ? 320 : 72)), p: null }; all.push(...g.whole); }
  const part = (b, cap, mat, shadow) => { if (!b || !b.count) return null; const m = mesh(b.geometry(), cap, 'traffic-part', mat, shadow); all.push(m); return m; };
  for (const key of ORDER) try {
    const q = KINDS[key].split(), n = CLOSE_MAX, M = q.mirror || [null, null];
    G[key].p = { shut: part(join(q.body, ...q.door, ...M), n), shutGlass: part(join(q.glass, ...q.pane), n, clear, false), body: part(q.body, n), glass: part(q.glass, n, clear, false), door: q.door.map((d) => part(d, n)), pane: q.pane.map((d) => part(d, n, clear, false)), mirror: M.map((d) => part(d, n)) };
  } catch (e) { console.error('Only from outside:', key, e); G[key].p = null; }
  const wheels = {}; for (const shape of Object.keys(SPEC)) wheels[shape] = part(wheelUnit(shape, low), CLOSE_MAX * 4); const helm = part(steeringWheel(1), CLOSE_MAX), helmBig = part(steeringWheel(1.35), 6);
  const lamps = mesh(glowPatch().geometry(), 700, 'traffic-part', paintMat, false), lit = new THREE.Color(); lamps.setColorAt(0, lit.setScalar(1)); lamps.instanceColor.setUsage(THREE.DynamicDrawUsage); all.push(lamps); // drawn once with every car's lamps that are on
  const glowOf = (hex, k) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; }, LAMP = { brake: glowOf(PAL.red, 2.6), turn: glowOf(PAL.cab, 1.9), turnF: glowOf(PAL.cab, 1.9), reverse: glowOf(PAL.white, 1.3), flash: glowOf(PAL.lamp, 3.2) };

  // ───────────────────────── the plan, read back ─────────────────────────
  /** Where the plan has this car at time tt. False: nowhere (yet). */
  const spot = { x: 0, z: 0, yaw: 0, v: 0, bits: 0 };
  function reference(c, tt) { const m = Math.floor(tt / CYCLE), b = wrapN(m - c.c.p); if (b > LAST) return false; const R = planned(m, b); if (!R) return false; read(R, c.c.i, tt - m * CYCLE, spot); c.rx = spot.x; c.rz = spot.z; c.ryaw = spot.yaw; c.rv = spot.v; c.bits = spot.bits; c.R = R; c.b = b; c.e = R.n * CYCLE + tt - m * CYCLE; return true; }
  let cycle = null, ready = false, now = 0, frames = 0, turn = 0;
  function muster(n) { // a new light: the last platoon has left, a new one comes in
    cycle = n; tidy(wrapN(n)); let k = 0; for (let i = 0; i < act.length; i++) { const c = act[i], b = wrapN(n - c.c.p); if (b <= LAST || c.claimed || c.loose) act[k++] = c; else byId.delete(c.id); } act.length = k;
    for (let b = 0; b <= LAST; b++) for (const d of platoon(n - b).cars) if (!byId.has(d.id)) { const c = new Car(d.id, d.key, d, d.seed); byId.set(d.id, c); act.push(c); }
  }

  // ───────────────────────── what is in the way ─────────────────────────
  const folk = [], alien = [], late = [], odd = []; let hitBy = null, hitWhat = 0, hitV = 0; // hitWhat: 1 a person, 2 something that stands there and should not, 3 a car of ours
  function look(c, x, z, yaw, dir) {
    let g = 99; hitBy = null; hitWhat = 0; hitV = 0; const s = Math.sin(yaw) * dir, k = Math.cos(yaw) * dir;
    for (let i = 0; i < folk.length; i++) { const w = folk[i], dx = w.x - x, dz = w.z - z, l = dx * s + dz * k - c.hl; if (l < -.5 || l > 26 || Math.abs(dx * k - dz * s) > c.hw + .42) continue; const d = Math.max(0, l - .25); if (d < g) { g = d; hitBy = w; hitWhat = 1; hitV = 0; } }
    const L = c.odd ? act : odd; for (let i = 0; i < L.length + alien.length; i++) {
      const h = i < L.length ? L[i] : alien[i - L.length]; if (h === c || h.on === false) continue; const dx = h.x - x, dz = h.z - z; if (Math.abs(dz) > 40 || Math.abs(dx) > 30) continue; const l = dx * s + dz * k; if (l <= 0) continue;
      const u = Math.sin(h.yaw - yaw), w = Math.cos(h.yaw - yaw), as = Math.abs(u), ac = Math.abs(w), hl = h.hl ?? 2.4, hw = h.hw ?? .95; let a = Math.abs(dx * k - dz * s); if (h.claimed && Math.abs(h.v) > 1) a = Math.min(a, Math.abs((dx + Math.sin(h.yaw) * h.v * .45) * k - (dz + Math.cos(h.yaw) * h.v * .45) * s)); if (a > c.hw + hl * as + hw * ac + .13) continue; const d = l - c.hl - hl * ac - hw * as; if (d < -1.5) continue; if (d < g) { g = Math.max(0, d); hitBy = h; hitV = Math.max(0, (h.v || 0) * w * dir); hitWhat = i >= L.length || h.claimed || h.loose ? 2 : 3; }
    }
    return g;
  }
  /** Is the strip round x empty between two heights on the avenue? */
  function strip(c, x, z0, z1, lookAhead) {
    for (let i = 0; i < folk.length; i++) if (Math.abs(folk[i].x - x) < c.hw + .6 && folk[i].z > z0 && folk[i].z < z1) return false;
    for (let i = 0; i < act.length + alien.length; i++) { const h = i < act.length ? act[i] : alien[i - act.length]; if (h === c || h.on === false) continue; const s = Math.abs(Math.sin(h.yaw)), k = Math.abs(Math.cos(h.yaw)), hl = h.hl ?? 2.4, hw = h.hw ?? .95, ez = hl * k + hw * s, ex = hl * s + hw * k, hv = (h.v || 0) * Math.cos(h.yaw), run = !lookAhead ? 0 : hv < 0 ? hv * 1.6 : Math.max(0, hv - c.vv) * 1.2; if (lookAhead && hv > c.vv + 1.2 && h.z - ez > c.z + c.hl + 2) continue; /* pulls away in front: slip in behind */ if (Math.abs(h.x - x) < c.hw + ex + .22 && h.z + ez + Math.max(0, run) > z0 && h.z - ez + Math.min(0, run) < z1) return false; } return true;
  }
  const bump = (c, x, z, yaw) => {
    for (const h of act) if (h !== c && h.on && Math.abs(h.z - z) < c.hl + h.hl + 1 && touch(x, z, yaw, c.hl + .04, c.hw + .04, h.x, h.z, h.yaw, h.hl, h.hw)) return true;
    for (const h of alien) if (h !== c) { const hl = h.hl ?? 2.4, hw = h.hw ?? .95; if (Math.abs(h.z - z) < c.hl + hl + 1 && touch(x, z, yaw, c.hl + .10, c.hw + .10, h.x, h.z, h.yaw, hl, hw)) return true; }
    const s = Math.sin(yaw), k = Math.cos(yaw); for (const w of folk) { const dx = w.x - x, dz = w.z - z; if (Math.abs(dx) + Math.abs(dz) < c.hl + 2 && Math.abs(dx * s + dz * k) < c.hl + .34 && Math.abs(dx * k - dz * s) < c.hw + .30) return true; } return false;
  };
  function toot(c, t, how, clip) { if (t < c.honkAt) return; c.horns++; c.hornFrom = t; c.hornTill = t + how; c.honkAt = t + how + (c.c.wild ? 1.6 : 3.2) + hash(c.seed, c.horns) * 5; if (clip) { c.actClip = clip; c.actT = t; } }
  const TEMPER = [['seatPalm', 'seatWave', 'seatHonk'], ['seatHonk', 'seatPalm', 'seatFist', 'seatLeanOut'], ['seatFist', 'seatLeanOut', 'seatHonk', 'seatPalm']];

  // ───────────────────────── what they make of you ─────────────────────────
  const asks = [], rogues = []; // cars that want into the lane beside them; cars one of the party drives
  const act1 = (c, t, clip, then = null) => { if (!clip || c.actClip && t < c.actT + .9) { if (clip && !c.then) { c.then = clip; c.thenT = t + 1.1; } return; } c.actClip = clip; c.actT = t; c.then = then; c.thenT = t + (clip === 'seatFlinch' ? .95 : 1.7); };
  // [mild, middling, hot]: first the fright, then the opinion
  const OPINION = { cut: ['seatShake', 'seatPalm', 'seatFist'], brake: ['seatShake', 'seatPalm', 'seatSlap'], near: [null, 'seatShake', 'seatFist'], head: ['seatPalm', 'seatPalm', 'seatLeanOut'], hit: ['seatShake', 'seatPalm', 'seatLeanOut'] }, WEIGHT = { cut: .5, brake: .4, near: .35, head: .6, hit: 1 };
  /** Something happened. Who takes it how depends on the driver, on what came before and on the day; nobody is angry about everything. */
  function react(c, kind, r, t, dx) {
    const n = ++c.horns, C = c.c, heat = (C.wild ? .5 : 0) + (1 - C.calm) * .75 + c.mood * .5 + (hash(c.seed, n, 41) - .5) * .5, m = heat < .42 ? 0 : heat < .85 ? 1 : 2; c.evAt = t; c.evW = WEIGHT[kind]; c.mood = Math.min(1, c.mood + WEIGHT[kind] * (.7 - C.calm * .45)); c.eyeOn = r; c.eyeTill = t + 1.6 + m;
    act1(c, t, 'seatFlinch', OPINION[kind][m]); if (c.actClip !== 'seatFlinch') { c.then = OPINION[kind][m]; c.thenT = t + .8; }
    if (m || kind === 'head') { c.hornFrom = t + .12; c.hornTill = t + (kind === 'head' ? .9 : m === 2 ? .85 : .28) + hash(c.seed, n, 43) * .3; c.honkAt = c.hornTill + 2.5; } if (kind === 'head' || kind === 'cut' && m === 2) c.flashTill = t + 1.1;
    if (kind !== 'hit' && kind !== 'brake' && c.offU >= 1) { const to = -Math.sign(dx || 1) * (.28 + .2 * hash(c.seed, n, 45)); if (strip(c, c.x + to, c.z - c.hl - .4, c.z + c.hl + 5, false)) { c.jt = to; c.jTill = t + (kind === 'head' ? .9 : .5); } }
    if (kind === 'hit') c.waitTill = t + 1.8 + C.calm * 1.8; else if (m === 2 && kind !== 'head') c.tail = t + 6 + hash(c.seed, n, 47) * 5;
  }
  /** Keeps an eye on whoever drives like that. */
  function feel(c, t, dt, g, who, what, vr) {
    if (c.then && t > c.thenT) { c.actClip = c.then; c.actT = t; c.then = null; }
    c.slow = what === 2 && who.claimed && c.vv > .25 && who.v > .25 && who.v < vr * .62 && g < 13 ? c.slow + dt : Math.max(0, c.slow - dt); let near = 9;
    for (const r of rogues) {
      const dx = r.x - c.x, dz = r.z - c.z; if (Math.abs(dz) > 26 || Math.abs(dx) > 9) continue; const s = Math.sin(r.yaw), k = Math.cos(r.yaw), vx = s * r.v, vz = k * r.v, gx = Math.abs(dx) - c.hw - r.hw * Math.abs(k) - r.hl * Math.abs(s), gz = Math.abs(dz) - c.hl - r.hl * Math.abs(k) - r.hw * Math.abs(s), rel = Math.hypot(vx, vz - c.vv); near = Math.min(near, gz < 14 ? gx : 9); let e = null;
      if (gx < .16 && gz < .16 && rel > 1.2) e = 'hit'; else if (vz < -2.5 && dz > 0 && gz < 20 && gx < .6) e = 'head'; else if (dz > 0 && gz < Math.max(4, c.vv * 1.1) && gx < .3 && c.near0 >= .3 && c.vv > 1.5) e = 'cut'; else if (who === r && r.dec > 4 && c.vv > 2.4 && g < c.vv * 1.4 + 1) e = 'brake'; else if (gx < .5 && gz < 0 && (rel > 5 || Math.abs(vx) > 1.6 && vx * dx < 0) && c.vv > .5) e = 'near';
      if (e && (t > c.evAt + 4.5 || WEIGHT[e] > (c.evW || 0) + .15 && t > c.evAt + .5)) react(c, e, r, t, dx);
    } c.near0 = near; if (t < c.tail && who && who.claimed && g < 7 && c.vv > 1 && t > c.flashTill + 1.3) c.flashTill = t + .55; // a hint in your mirror
  }
  /** A way round whatever stands there: the lane beside, or as much of the road as there is. Some leave you room and a blinker, some come past slowly with a look, some with the horn. */
  function way(c, who, what, t, held, g) {
    const C = c.c, n = c.horns + (c.tries = (c.tries || 0) + 1), q = hash(c.seed, 51, Math.floor(t / 20)) * .7 + (1 - C.calm) * .45 + c.mood * .5 + (C.wild ? .6 : 0), kind = q < .55, hot = q > .98, yaw = who.yaw || 0, ex = what === 1 ? .30 : (who.hl ?? 2.4) * Math.abs(Math.sin(yaw)) + (who.hw ?? .95) * Math.abs(Math.cos(yaw)), ez = what === 1 ? .3 : (who.hl ?? 2.4) * Math.abs(Math.cos(yaw)) + (who.hw ?? .95) * Math.abs(Math.sin(yaw)), pad = what === 1 ? (kind ? .95 : .68) : kind ? .55 : .32, side = hash(c.seed, 53) < .5 ? 1 : -1; let best = 1e9, to = 0;
    for (let i = 0; i < 7; i++) { const x = i < 3 ? laneX(i) : i < 5 ? who.x + (i === 3 ? 1 : -1) * (ex + c.hw + pad) : i === 5 ? 4.5 : -5.5; if (Math.abs(x - c.x) < .15) continue; if (x < -5.55 || x > 4.55 || Math.abs(x - who.x) < ex + c.hw + (what === 1 ? .62 : .24)) continue; const cost = Math.abs(x - c.x) + (i > 2 ? .5 : 0) - (Math.sign(x - c.x) === side ? .5 : 0); if (cost < best && strip(c, x, c.z - c.hl - .9, !held && what === 2 && i < 3 ? c.z + c.hl + 3.5 + c.vv * 1.6 /* a lane that flows: room for yourself is enough, then you follow */ : Math.min(who.z + ez + c.len + 3 + (held ? 0 : c.vv * 1.5), c.z + 30), true)) { best = cost; to = x; } }
    if (best > 1e8) { const l = c.x < -2.5 ? 1 : c.x < 1.5 ? (side > 0 ? 2 : 0) : 1; c.ask = t; c.askX = laneX(l); c.sig = Math.sign(c.askX - c.x); return; } // no gap yet: ask for one
    const d = Math.abs(to - c.x); c.off0 = c.off; c.offT = to - c.rx; c.offU = 0; c.offD = Math.max((c.key === 'bus' ? 4 : 0) + Math.min(what === 1 ? 5 : 5.6, 1.6 + Math.max(0, g) * 1.15), d * 2.1, c.vv * 1.9); c.sig = hot ? 0 : Math.sign(to - c.x); c.slow = 0; c.ask = -9; c.pass = { who, ex: ez, kind, hot, car: what === 2, v: kind ? 3.4 : hot ? 7 : 2.1, seen: false }; if (hot && hash(c.seed, n, 9) < .6) act1(c, t, 'seatSlap');
  }

  /** One car, one frame: how far it gets. */
  function drive(c, t, dt, cam) {
    if (!reference(c, t - c.lag)) { c.on = false; c.lag = c.off = c.offT = 0; c.offU = 1; return; }
    const far = Math.abs(c.rz - cam.z) > LIVE; if (Math.abs(c.rz) > FAR_Z) { c.on = false; c.lag = 0; return; } const was = c.on; c.on = true;
    if (far || !was) { if (c.lag > 0) { c.lag = far ? Math.max(0, c.lag - dt * .5) : 0; reference(c, t - c.lag); } if (!was) { c.off = c.offT = 0; c.offU = 1; } set(c, c.rx + c.off, c.rz, c.ryaw, c.rv); if (!was) { c.fresh = true; c.vv = Math.abs(c.rv); } return; }
    const dir = c.rv < -.02 ? -1 : 1, vr = Math.abs(c.rv), C = c.c, isOdd = c.odd; const over = c.offU < 1; let g = over ? look(c, clamp(c.rx + c.offT, -5.6, 4.6), c.z, 0, dir) : look(c, c.x, c.z, c.yaw, dir), who = hitBy, what = hitWhat, hv = hitV;
    const rl = c.z + c.hl < lineZ(c.b) + 1.2 ? lineZ(c.b) : lineZ(c.b + 1), rt = t - Math.floor(t / CYCLE) * CYCLE, red = rt > 21 && c.z + c.hl < rl + 1 && c.z + c.hl > rl - 70; // nobody hurries you at a red light
    const wait = C.wild ? 1 : .9 + C.calm * 2.7 - c.mood * .7, creep = C.calm < .6 && what === 2 && hv < .5 ? Math.min(2, Math.floor(c.blocked / 1.1)) * .45 : 0; // the impatient roll up a little, and a little more
    let stop = what === 1 ? (C.wild ? 1.0 : 2.9 + C.calm * .6) : what === 2 ? (C.wild ? 4.2 : hv > 1.5 ? (t < c.tail ? 1.7 : 3.2) : 4.7) - creep : .75; // room enough to steer round it; a Laxi would rather breathe on your knees
    const front = c.z + c.hl, L = lineZ(c.b), real = t - Math.floor(t / CYCLE) * CYCLE; if (c.lag > .6 && front < L + 1.2 && front > L - 30 && real > 20.5 && L - front < g) { g = Math.max(0, L - front); who = null; what = 4; hv = 0; stop = .2; } // too late for this light: wait for the next
    for (const h of asks) if (h !== c && what !== 2 && C.calm > .3 && !C.wild && Math.abs(c.x - h.askX) < 1.6 && h.z > c.z + 1) { const d = h.z - h.hl - 1.3 - front; if (d > -1.6 && d < g && d < 16) { g = Math.max(0, d); who = null; what = 5; hv = d > .3 ? Math.max(0, h.vv) : Math.max(0, h.vv - .7); stop = 0; if (c.nice < t) { c.nice = t + 14; c.flashTill = t + .5; if (C.calm > .5) act1(c, t, 'seatGo'); } } } // somebody ahead has to get round something: let them in
    let most = Math.sqrt(2 * 4.4 * Math.max(0, g - stop) + hv * hv); if (t < c.waitTill) most = 0; if (t < c.tap) most = Math.min(most, Math.max(1.4, vr * .4));
    if (c.pass && who !== c.pass.who && Math.abs(c.pass.who.z - c.z) < c.hl + c.pass.ex + 1.6) most = Math.min(most, c.pass.v);
    if (what === 3 && t < who.backTill && g < 2.4 && t > c.backTill && c.backs < 4) { c.backs++; c.backTill = who.backTill + .5; } // the one in front needs a metre
    feel(c, t, dt, g, who, what, vr); let rate = 1, back = false;
    if (t < c.backTill && vr > .5 && look(c, c.x, c.z, c.yaw, -dir) > 1.1) { back = true; c.vv += clamp(-.95 - c.vv, -2.2 * dt, 4 * dt); rate = clamp(c.vv / vr, -.5, 1); }
    else if (isOdd || most < vr) {
      const want = Math.min(vr * (c.lag > .05 ? (C.wild || c.pass?.hot ? 1.6 : 1.36) : 1), most); // the foot goes down and comes up by degrees, unless there is no time for that
      const a = clamp((want - c.vv) * 7, -9, 2.7); c.ac += clamp(a - c.ac, -55 * dt, 11 * dt); if (a < 0 && c.ac > 0) c.ac = 0; c.vv += c.ac * dt; if (a > 0 && c.vv > want || a <= 0 && c.vv < want) { c.vv = want; c.ac = 0; } const last = Math.sqrt(2 * 8 * Math.max(0, g - Math.min(stop, .6)) + hv * hv); if (c.vv > last) c.vv = Math.max(last, c.vv - 14 * dt); if (c.vv < 0) c.vv = 0; rate = vr > .08 ? Math.min(1.6, c.vv / vr) : 1;
    } else { c.vv = vr; c.ac = 0; }
    if (rate === 1 && c.lag > 0 && vr < .02 && !busy(c)) { const x = c.rx, z = c.rz, lag = Math.max(0, c.lag - Math.min(.8, dt * 24)); if (reference(c, t - lag) && Math.abs(c.rz - z) < .03 && Math.abs(c.rx - x) < .03) c.lag = lag; } // the plan is standing still: no need to wait as long as it does
    c.lag = Math.max(0, c.lag + (1 - rate) * dt); if (c.lag < .02 && rate >= 1) c.lag = 0; if (!reference(c, t - c.lag)) { c.on = false; return; }
    // Out of the lane and back, by the metre; backwards as well
    let x = c.rx, yaw = c.ryaw; const moved = Math.abs(c.rz - c.z) * (back ? -1 : 1), u0 = c.offU, j0 = c.jx;
    if (c.offU < 1) { c.offU = clamp(c.offU + moved / c.offD); c.off = lerp(c.off0, c.offT, c.offU * c.offU * (3 - 2 * c.offU)); yaw += Math.atan((c.offT - c.off0) * 6 * c.offU * (1 - c.offU) / c.offD); if (back && c.offU <= 0) { c.offT = c.off = c.off0; c.offU = 1; c.pass = null; } }
    // A jerk at the wheel, and back
    if (t > c.jTill) c.jt = 0; if (c.jt || c.jx || c.jv) { const h = Math.min(dt, .04), v = clamp(c.vv / 3); c.jv += ((c.jt * v - c.jx) * 30 - c.jv * 9) * h; c.jx += c.jv * h; if (!c.jt && Math.abs(c.jx) + Math.abs(c.jv) < .004) c.jx = c.jv = 0; yaw += Math.atan2(c.jv, Math.max(2.5, c.vv)); }
    x = clamp(x + c.off + c.jx, -5.6, 4.6); if (isOdd && dt > 0) { const y = wrap(yaw - c.yaw), m = (.5 + Math.abs(c.vv) * .45) * dt; yaw = c.yaw + clamp(y, -m, m); } // no nose swings round on the spot
    if (isOdd && dt > 0 && moved !== 0 && bump(c, x, c.rz, yaw) && !bump(c, c.x, c.z, c.yaw)) { c.lag = Math.max(0, c.lag + rate * dt); c.vv = c.ac = 0; c.offU = u0; c.jx = j0; c.jv = c.jt = 0; if (u0 < 1) c.off = lerp(c.off0, c.offT, u0 * u0 * (3 - 2 * u0)); reference(c, t - c.lag); set(c, c.x, c.z, c.yaw, 0); if (back) c.backTill = t; else if (u0 < 1 && (c.jam = (c.jam || 0) + dt) > .5 && c.backs < 4) { c.jam = 0; c.backs++; c.backTill = t + 2.4; } } // does not fit: back a bit, and once more
    else { set(c, x, c.rz, yaw, isOdd ? c.vv * dir : c.rv); c.jam = 0; }
    // Nerves
    const held = vr > .5 && Math.abs(c.vv) < .25 && what > 0 && what < 4, you = what === 1 || what === 2 && !!who.claimed; c.blocked = (held || back) && !(red && c.blocked > .6) ? c.blocked + dt : Math.max(0, c.blocked - dt * 3); c.angry = what === 1 && c.blocked > .3; c.mood = Math.max(0, c.mood - dt * .02);
    if (held && you) { c.held = who; if (c.blocked > .5 && c.eyeTill < t) { c.eyeOn = who; c.eyeTill = t + 1.6; } if (c.nice < t && C.calm > .55 && c.blocked > .7 && !C.wild && c.mood < .4) { c.nice = t + 9; act1(c, t, 'seatGo'); } } // you first
    else if (c.vv > 1.5 && c.offU >= 1 && c.offT === 0) c.backs = 0;
    if (!held && c.held && c.vv > 1) { if (C.calm > .45 && c.mood < .4 && !c.pass && c.offT === 0 && hash(c.seed, c.horns, 21) < .6) act1(c, t, 'seatThanks'); c.held = null; } // you made room
    if (held && !red && c.blocked > (C.wild ? .5 : .9 + C.calm * 3.6) && t > c.honkAt) { const T = TEMPER[C.wild ? 2 : C.calm > .66 ? 0 : C.calm > .3 ? 1 : 2]; toot(c, t, C.wild ? 1.7 : .3 + (1 - C.calm) * .7, T[Math.floor(hash(c.seed, c.horns, 3) * T.length)]); }
    if (what === 1 && most < vr * .5 && c.vv > 2 && t > c.honkAt) toot(c, t, .4, C.calm < .5 ? 'seatPalm' : 'seatFlinch'); // whoa
    if (c.offT === 0 && c.offU >= 1 && !back && (what === 1 || what === 2) && Math.abs(c.yaw) < .05 && t > c.waitTill && !red && (held && hv < 1.6 && c.blocked > wait || c.slow > wait * .8 + .4)) { // round it, then
      const need = (what === 1 ? 2.2 : 3.3) + (c.key === 'bus' ? 1.6 : 0); if (g < need && held && c.backs < 3) { c.backs++; c.backTill = t + 2.6; } else if (t > (c.tryAt || 0) || t < c.tryAt - 9) { c.tryAt = t + .35; way(c, who, what, t, held, g); }
    } else if (c.offT !== 0 && c.offU >= 1) {
      const to = c.rx, p = c.pass, sharp = p && !p.kind && p.car; if (c.vv > .8 && strip(c, to, c.z - c.hl - (sharp ? 1.5 : 2.6), c.z + c.hl + 9, true)) { c.off0 = c.off; c.offT = 0; c.offU = 0; c.offD = Math.max(sharp ? 7 : 9, c.vv * (sharp ? 1.3 : 1.9)); c.sig = sharp ? 0 : Math.sign(c.rx - c.x); if (sharp && !p.hot && hash(c.seed, c.horns, 23) < .6) c.tap = t + 1.7; c.pass = null; c.backs = 0; } // right in front of your bumper, and a touch of the brake
    } if (c.offU >= 1 && t > c.ask + .3) c.sig = 0;
    const p = c.pass; if (p && !p.seen && p.who.z - c.z < c.hl * .5 + 1) { p.seen = true; c.eyeOn = p.who; c.eyeTill = t + (p.kind ? 1.1 : 2.8); const left = p.who.x > c.x; if (p.hot) { toot(c, Math.max(t, c.honkAt), .7, left ? 'seatFist' : 'seatPalm'); } else act1(c, t, p.kind ? (hash(c.seed, c.horns, 25) < .35 ? 'seatThanks' : null) : 'seatGlare'); }
    // Hopelessly late and nobody looks: be where one should be
    if ((c.lag > 2.5 || c.offT !== 0 && c.offU >= 1) && !busy(c) && c.dist > 26 && !seen(c.x, c.z, c.hl)) { const lag = c.lag; reference(c, t); if (Math.hypot(c.rx - cam.x, c.rz - cam.z) > 26 && !seen(c.rx, c.rz, c.hl) && !bump(c, c.rx, c.rz, c.ryaw) && strip(c, c.rx, c.rz - c.hl - .5, c.rz + c.hl + .5, false)) { c.lag = c.off = c.offT = 0; c.offU = 1; c.fresh = true; c.pass = null; c.sig = c.jx = c.jv = c.backs = 0; c.vv = Math.abs(c.rv); set(c, c.rx, c.rz, c.ryaw, c.rv); } else { c.lag = lag; reference(c, t - lag); } }
  }
  const set = (c, x, z, yaw, v) => { c.x = x; c.z = z; c.yaw = yaw; c.v = v; };
  const busy = (c) => { if (!c.R) return false; for (const T of c.R.tracks) if (T.i === c.c.i && c.e > T.t - 2 && c.e < (T.end || T.t + 6)) return true; return false; };

  // ───────────────────────── springs, doors, windows ─────────────────────────
  function live(c, t, dt) {
    if (c.fresh || dt <= 0) { c.px = c.x; c.pz = c.z; c.pyaw = c.yaw; c.pv = c.v; if (c.fresh) { c.acc = c.pitch = c.roll = c.steer = c.pv2 = c.rv2 = 0; c.still = Math.abs(c.v) < .05 ? 3 : 0; } c.fresh = false; }
    const v = c.v, k = (r) => 1 - Math.exp(-dt * r); if (dt > 0) c.acc += (clamp((v - c.pv) / dt, -9, 6) - c.acc) * k(9); const turned = dt > 0 ? wrap(c.yaw - c.pyaw) / dt : 0; c.still = Math.abs(v) < .06 ? c.still + dt : 0; c.spin = (c.spin + v * dt / c.S.r) % TAU;
    const P = c.pose, own = c.claimed; if (own) c.brake = P.brake; else { const m = -c.acc * (c.key === 'bus' ? .003 : .0062); const h = Math.min(dt, .04); c.pv2 += ((clamp(m, -.035, .048) - c.pitch) * 95 - c.pv2 * 11) * h; c.pitch += c.pv2 * h; c.rv2 += ((clamp(v * turned * .0075, -.045, .045) - c.roll) * 80 - c.rv2 * 10) * h; c.roll += c.rv2 * h; if (Math.abs(v) > .25) c.steer += (clamp(Math.atan(c.wheelbase * turned / v), -.55, .55) - c.steer) * k(8); c.brake = c.moves && !c.loose && (c.bits & F.BRAKE || c.acc < -.9 || c.odd && c.vv < .05) ? 1 : 0; }
    let d0 = own ? P.door : 0, d1 = 0, d2 = 0, open = c.c && c.c.open && !c.loose ? 1 : 0; const R = c.R;
    if (R && !own && !c.loose) {
      for (const D of R.doors) { if (D.i !== c.c.i || c.e < D.t0 || c.e > D.t1 + .6) continue; if (D.k >= 0 && !(R.tracks[D.k] && R.tracks[D.k].show)) continue; const a = ss(D.t0, D.t0 + .55, c.e) * (1 - ss(D.t1, D.t1 + .38, c.e)) * (1 - .30 * clamp(Math.abs(v) / 5) * (.6 + .4 * Math.sin(c.e * 5.2))); // left open on the move, it swings
        if (D.d === 0) d0 = Math.max(d0, a); else if (D.d === 1) d1 = Math.max(d1, a); else d2 = Math.max(d2, a); }
      if (!open) { for (const A of R.acts) if (A.i === c.c.i && OUTSIDE.has(A.clip) && c.e > A.t - 1.1 && c.e < A.t + 3) { open = 1; break; } if (c.bits & F.LEAN || t - c.actT < 3 && OUTSIDE.has(c.actClip)) open = 1; }
    }
    const D = c.doors; if (own || c.loose || !R) { D[0] += (d0 - D[0]) * k(12); D[1] += (0 - D[1]) * k(6); D[2] += (0 - D[2]) * k(6); if (D[0] < .003) D[0] = 0; if (D[1] < .003) D[1] = 0; if (D[2] < .003) D[2] = 0; } else { D[0] = d0; D[1] = d1; D[2] = d2; }
    c.win = clamp(c.win + clamp(open - c.win, -dt * .45, dt * 1.25)); c.fold = clamp(c.fold + (c.bits & F.FOLD && !own && !c.loose ? dt * 2.2 : -dt * 1.6));
    c.horn = own ? c.pose.horn : t < c.hornTill; c.px = c.x; c.pz = c.z; c.pyaw = c.yaw; c.pv = v;
  }

  // ───────────────────────── drawing ─────────────────────────
  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), ball = new THREE.Sphere(new THREE.Vector3(), 4), E = new THREE.Euler(0, 0, 0, 'YXZ'), B = new THREE.Matrix4(), W = new THREE.Matrix4(), M = new THREE.Matrix4(), T1 = new THREE.Matrix4();
  const seen = (x, z, r = 1) => { ball.radius = r + .8; ball.center.set(x, 1, z); return fr.intersectsSphere(ball); };
  const put = (m, X) => { if (m && m.count < m.instanceMatrix.count) X.toArray(m.instanceMatrix.array, m.count++ * 16); };
  const local = (x, y, z, rx, ry, rz) => { T1.makeRotationFromEuler(E.set(rx, ry, rz)); T1.elements[12] = x; T1.elements[13] = y; T1.elements[14] = z; return T1; };
  function lamp(c, far, t) {
    const b = c.loose || c.parked ? 0 : c.bits, on = (t * 1.35 + (c.seed % 97) * .37) % 1 < .55, haz = b & F.HAZARD || t < c.waitTill && !c.claimed; let brake = c.brake, left = on && (b & F.LEFT || haz || c.sig > 0), right = on && (b & F.RIGHT || haz || c.sig < 0), back = c.claimed ? c.v < -.2 : b & F.REVERSE || c.v < -.2 && t < c.backTill, flash = b & F.FLASH || c.horn || t < c.flashTill && ((c.flashTill - t) * 3.4) % 1 > .45;
    if (c.claimed) { left = right = false; flash = c.horn; } else if (c.horn && !(((t - c.hornFrom) / .42) % 1 < .62)) flash = false; if (!brake && !left && !right && !back && !flash) return;
    for (const l of c.S.lamps) {
      const n = l[0], rear = n === 'brake' || n === 'turn' || n === 'reverse'; if (n === 'brake' ? !brake : n === 'reverse' ? !back : n === 'flash' ? !flash : !left && !right) continue; const C = LAMP[n];
      for (let s = -1; s < 2; s += 2) { if ((n === 'turn' || n === 'turnF') && !(s > 0 ? left : right)) continue; if (lamps.count >= 700) return; const out = far ? .06 : 0, z = rear ? -c.hl + l[3] - out : c.hl + l[3] + out; local(s * l[1], l[2], z, 0, rear ? PI - s * l[6] : s * l[6], 0); T1.scale(size.set(l[4], l[5], 1)); M.multiplyMatrices(B, T1); lamps.instanceColor.array.set(C, lamps.count * 3); put(lamps, M); }
    }
  }
  const size = new THREE.Vector3();
  function draw(c, t, cam) {
    const d = c.dist = Math.hypot(c.x - cam.x, c.z - cam.z); c.near = false; if (d > 24 && !seen(c.x, c.z, c.hl)) return; const g = G[c.key], p = g.p, S = c.S;
    const idle = (c.moves && !c.loose || c.claimed) && d < CLOSE ? .0011 * Math.sin(t * 29 + c.seed) + .0007 * Math.sin(t * 47 + c.seed * 2) : 0;
    B.makeRotationFromEuler(E.set(c.pitch, c.yaw, c.roll)); B.elements[12] = c.x; B.elements[13] = c.y + idle; B.elements[14] = c.z;
    if (d < 130 && (c.moves || c.claimed)) lamp(c, d >= NEAR, t);
    if (!p || d >= CLOSE && !(c.claimed && d < NEAR) || close.length >= CLOSE_MAX) { put(g.whole[d < NEAR ? 0 : 1], B); return; }
    c.near = true; close.push(c); const D = c.doors;
    if (D[0] + D[1] + D[2] < .004 && c.win < .01 && c.fold < .01) { put(p.shut, B); put(p.shutGlass, B); }
    else {
      put(p.body, B); put(p.glass, B);
      for (let i = 0; i < 3; i++) {
        const q = S.doors[i]; if (!q) continue; const a = D[i]; if (q.slide) local(.045 * ss(0, .2, a), 0, -q.slide * a, 0, 0, 0); else { const h = q.hinge, f = -q.s * q.far * a; local(h[0], 0, h[1], 0, f, 0); M.makeTranslation(-h[0], 0, -h[1]); T1.multiply(M); } W.multiplyMatrices(B, T1); put(p.door[i], W); if (!p.pane[i]) continue;
        if (i === 0 && c.win > .01) { const w = 1 - .97 * ss(0, 1, c.win), y0 = c.S === SPEC.van ? 1.47 : c.S === SPEC.suv ? 1.13 : 1.02, x0 = c.S === SPEC.van ? 1.0 : .87; M.makeScale(w, w, 1); M.elements[12] = x0 * (1 - w) - .012 * (1 - w); M.elements[13] = y0 * (1 - w); W.multiply(M); } put(p.pane[i], W);
      }
      if (p.mirror[0]) for (let i = 0; i < 2; i++) { const s = i ? -1 : 1; local(s * .93, 0, .72, 0, s * 1.15 * ss(0, 1, c.fold), 0); M.makeTranslation(-s * .93, 0, -.72); T1.multiply(M); W.multiplyMatrices(B, T1); put(p.mirror[i], W); }
    }
    // Wheels stand on the road whatever the body does
    W.makeRotationY(c.yaw); W.elements[12] = c.x; W.elements[13] = c.y; W.elements[14] = c.z; const w = wheels[K(c)], r = S.r;
    for (let a = 0; a < 2; a++) for (let s = -1; s < 2; s += 2) { local(s * S.track, r, a ? S.rearAxle : S.front, s * c.spin, (s > 0 ? 0 : PI) + (a ? 0 : c.steer), 0); M.multiplyMatrices(W, T1); put(w, M); }
    const h = S.seat, bus = S === SPEC.bus; local(h[0], h[1] + .28, h[2] + .44, bus ? 1.0 : .42, 0, 0); M.makeRotationZ(-c.steer * 6.5); T1.multiply(M); M.multiplyMatrices(B, T1); put(bus ? helmBig : helm, M);
  }
  const K = (c) => KINDS[c.key].shape;

  // ───────────────────────── people in and beside the cars ─────────────────────────
  const at = (c, x, z, o) => { const s = Math.sin(c.yaw), k = Math.cos(c.yaw); o.x = c.x + k * x + s * z; o.z = c.z - s * x + k * z; return o; };
  /** On a seat: hip at [x, y, z] of the car. */
  const sit = (c, x, y, z, o) => { at(c, x, z, o); o.y = c.y + y - z * c.pitch + x * c.roll; o.yaw = c.yaw; o.pin = true; };
  function driver(c) {
    const who = known(c.c.who), L = clipsOf(who), eyes = { x: 0, y: 1.4, z: 0 }, w = { person: who, inCar: true, base: 'seatDrive', prev: null, since: -9, at(t, o) {
      if (!c.near || c.claimed || c.loose || c.away || !c.on) { o.hide = true; return; } const S = c.seat; sit(c, S[0], S[1], S[2], o); const R = c.R, i = c.c.i;
      let want = c.still > 3.5 ? (hash(c.seed, Math.floor(t / 11)) < .24 ? 'seatPhone' : 'seatWait') : hash(c.seed, 2) < .5 ? 'seatDrive2' : 'seatDrive'; if (!(want in L)) want = 'seatDrive'; if (want !== w.base) { w.prev = w.base; w.base = want; w.since = t; }
      const ph = t / L[w.base].dur + (c.seed % 89) / 89; o.clip = w.base; o.phase = ph; const m = ss(0, .6, t - w.since); if (w.prev && m < 1) { o.clip = w.prev; o.phase = t / L[w.prev].dur + (c.seed % 89) / 89; o.clip2 = w.base; o.phase2 = ph; o.mix = m; }
      let clip = null, u = 0, len = 0; if (R) for (const A of R.acts) if (A.i === i && A.clip in L && c.e >= A.t) { const n = A.d || L[A.clip].dur; if (c.e < A.t + n) { clip = A.clip; u = c.e - A.t; len = n; } }
      if (c.actClip && c.actClip in L && t >= c.actT && t < c.actT + L[c.actClip].dur) { clip = c.actClip; u = t - c.actT; len = L[clip].dur; } if (!clip && c.bits & F.REVERSE && 'seatLookBack' in L) { clip = 'seatLookBack'; u = L[clip].dur * .45; len = L[clip].dur; }
      if (clip) { if (o.clip2) { o.clip = w.base; o.phase = ph; } o.clip2 = clip; o.phase2 = L[clip].once ? Math.min(1, u / L[clip].dur) : u / L[clip].dur; o.mix = ss(0, .28, u) * (1 - ss(len - .32, len, u)); }
      // Eyes: on whoever is meant, on you when you stand in the way, on an arm in the air
      const P = ctx.player; if (R) for (const y of R.eyes) if (y.i === i && c.e > y.t0 && c.e < y.t1) { const q = byId.get(100 + c.c.p * 32 + y.j); if (q && q.on) { at(q, q.seat[0], q.seat[2], eyes); eyes.y = 1.42; o.gaze = eyes; o.gazeK = .9; } }
      if (c.eyeOn && t < c.eyeTill) { const q = c.eyeOn; if (Math.hypot(q.x - c.x, q.z - c.z) < 18) { eyes.x = q.x; eyes.z = q.z; eyes.y = q.hl ? 1.35 : 1.6; o.gaze = eyes; o.gazeK = 1; } }
      if (c.angry && P && !P.inside && Math.hypot(P.x - c.x, P.z - c.z) < 12) { eyes.x = P.x; eyes.z = P.z; eyes.y = 1.6; o.gaze = eyes; o.gazeK = 1; }
    } }; return w;
  }
  /** Who sits in the back now: a name, or null. */
  function backSeat(c) {
    if (!c.S.rear || !c.c || c.empty || !c.R) return null; let p = c.R.pass0[c.c.i]; for (const T of c.R.tracks) if (T.i === c.c.i) { if (T.type === 'board' && c.e > T.t + 2.9) p = T.show === null ? null : 'guest'; else if (T.type === 'drop') { if (c.e > T.t) p = null; else c.passSide = T.s; } }
    return p === 'guest' ? c.guest || (c.guest = someone(hash(c.id, 77))) : p;
  }
  /** They move over in time to the side they will get out. */
  function passenger(c) { const w = { person: 'man', inCar: true, side: c.passSide, last: 0, at(t, o) { if (!c.near || c.claimed || c.loose || !c.on) { o.hide = true; return; } const S = c.S.rear, L = clipsOf(w.person), clip = c.still > 6 && 'seatPhone' in L && hash(c.seed, 31, Math.floor(t / 15)) < .3 ? 'seatPhone' : 'seatPassenger' in L ? 'seatPassenger' : 'seatWait'; w.side += clamp(c.passSide - w.side, -1, 1) * clamp((t - w.last) * 1.6); w.last = t; sit(c, S[0] * w.side, S[1], S[2], o); o.clip = clip; o.phase = t / L[clip].dur + .37; } }; return w; }

  // Somebody on foot who has to do with a car. Seated: their hip on the seat; standing: their feet at (bx, bz) beside it; m = how far they are in.
  const shows = [], HIP = .93, tmp = { x: 0, z: 0 };
  const beside = (c, side, d, o) => { const q = c.S.doors[d]; return at(c, side * (c.hw + .45), (q ? q.z0 : -.9) + .14, o); };
  function halfway(o, c, side, seat, m, bx, bz, stand, seated, t, L) {
    at(c, seat[0] * side, seat[2], tmp); const k = ss(0, 1, m), g = groundY(bx, bz), hip = lerp(g + HIP, c.y + seat[1], k); o.x = lerp(bx, tmp.x, k); o.z = lerp(bz, tmp.z, k); o.y = hip - (1 - k) * HIP; o.yaw = c.yaw; o.clip = stand; o.phase = t / L[stand].dur; o.clip2 = seated; o.phase2 = t / L[seated].dur; o.mix = k; o.lean = side * .34 * Math.sin(PI * k); o.pin = true;
  }
  const footing = (o, L, name, t, len, u, run) => { // walk `run` metres done at time u of len seconds, from standing to standing
    o.clip = 'stand'; o.phase = t / L.stand.dur; o.clip2 = name; o.phase2 = run / (L[name].stride || 1.4); o.mix = ss(0, .16, u) * (1 - ss(len - .2, len, u));
  };
  /** Nearest real person to where somebody was seen with an arm up. */
  function hailer(h) { let best = null, far = 1.1; for (const w of ctx.crowd?.list || []) { if (w.x === undefined || w.over || w.friend || !w.body || !PLAIN.test(w.person) || PEOPLE[w.person]?.rare) continue; const d = Math.hypot(w.x - h.x, w.z - h.z); if (d < far) { far = d; best = w; } } return best; }
  /** Pavement line for somebody leaving from (x, z): out to the middle of the pavement and along it, not over the next corner. */
  function wayOff(x, z, seed) {
    const e = x < -.5 ? -1 : 1, px = e < 0 ? -10.4 - hash(seed, 1) * 1.6 : 9.4 + hash(seed, 1) * 1.6; let lo = -230, hi = 230; for (const s of STREETS) { if (s.z < z) lo = Math.max(lo, s.z + s.half + 2); else hi = Math.min(hi, s.z - s.half - 2); } if (lo > hi) { lo = z - 4; hi = z + 4; }
    const dir = hash(seed, 2) < .5 ? -1 : 1, L = 13 + hash(seed, 3) * 18; let end = clamp(z + dir * L, lo, hi); if (Math.abs(end - z) < 8) end = clamp(z - dir * L, lo, hi); const z1 = z + Math.sign(end - z) * Math.min(3, Math.abs(end - z)); const P = [[x, z], [px, z1], [px, end]], a = Math.hypot(px - x, z1 - z), b = Math.abs(end - z1); return { P, a, b, len: a + b };
  }
  const along = (Q, s, o) => { const [p, q, r] = Q.P; if (s < Q.a || Q.b < .01) { const f = clamp(s / Math.max(Q.a, .01)); o.x = lerp(p[0], q[0], f); o.z = lerp(p[1], q[1], f); } else { const f = clamp((s - Q.a) / Q.b); o.x = lerp(q[0], r[0], f); o.z = lerp(q[1], r[1], f); } return o; };
  /** From (P[0]) away on foot, starting at u = 0. */
  function leave(s, u, t, o, L) {
    const Q = s.way, v = 1.22 + hash(s.seed, 5) * .3, T = Q.len / v + .4, d = clamp(u < .4 ? v * u * u / .8 : v * (u - .2), 0, Q.len); along(Q, Math.max(0, d - .5), tmp); const x0 = tmp.x, z0 = tmp.z; along(Q, Math.min(Q.len, d + .5), tmp); const yaw = Math.atan2(tmp.x - x0, tmp.z - z0); along(Q, d, o); o.y = groundY(o.x, o.z);
    const name = 'walkBrisk' in L && hash(s.seed, 6) < .4 ? 'walkBrisk' : 'walk'; s.yaw = u < .05 ? s.yaw : s.yaw + wrap(yaw - s.yaw) * .12; o.yaw = s.yaw; footing(o, L, name, t, T, u, d); if (u > T) { const n = ['phone', 'look', 'stand2', 'phoneCall'][Math.floor(hash(s.seed, 7) * 4)], c = n in L ? n : 'stand'; o.clip = 'stand'; o.clip2 = c; o.phase2 = (u - T) / L[c].dur; o.mix = ss(0, .5, u - T); }
  }
  const once = (o, L, names, seed, u, t0) => { let n = 0; for (const k of names) if (k in L) n++; if (!n || u < t0) return; let i = Math.floor(hash(seed, 9) * n), c = null; for (const k of names) if (k in L && i-- === 0) c = k; const d = L[c].once ? L[c].dur : 3; if (u > t0 + d) return; if (o.clip2 && o.mix > .98) { o.clip = o.clip2; o.phase = o.phase2; } o.clip2 = c; o.phase2 = (u - t0) / L[c].dur; o.mix = ss(0, .25, u - t0) * (1 - ss(d - .3, d, u - t0)); };

  function begin(R, T, c, t) {
    T.show = null; if (c.claimed || c.loose || !c.S.rear) return; const u0 = c.e - T.t; if (u0 > .8) { if (T.type === 'board' && c.dist < 45) c.empty = true; return; } const s = { T, c, type: T.type, t0: t - u0, seed: T.seed, side: T.s, over: false, w: null, person: null, x: 0, z: 0, yaw: c.yaw, way: null, sx: 0, sz: 0, bx: 0, bz: 0, lost: false };
    beside(c, T.s, T.d, tmp); s.bx = tmp.x; s.bz = tmp.z;
    if (T.type === 'board' || T.type === 'jilt') {
      const w = T.hail && hailer(T.hail); if (!w || !('seatPassenger' in clipsOf(w.person)) || Math.hypot(w.x - s.bx, w.z - s.bz) > 3.2) { if (T.type === 'board') c.empty = true; return; }
      s.w = w; s.person = w.person; s.x = w.x; s.z = w.z; s.yaw = w.body && w.body.sx !== undefined ? Math.atan2(c.x - w.x, c.z - w.z) : c.yaw; s.fn = (tt, o) => rider(s, tt, o); w.over = s.fn; c.empty = false; c.passSide = T.s;
    } else {
      const who = known(T.type === 'driver' ? c.c.who : T.who === 'guest' ? c.guest || (c.guest = someone(hash(c.id, 77))) : T.who); if (T.type === 'drop' && c.empty || !('seatPassenger' in clipsOf(who)) || !('seatDrive' in clipsOf(who))) return; s.person = who; s.w = { person: who, inCar: true, at: (tt, o) => (s.type === 'drop' ? getOut(s, tt, o) : lookRound(s, tt, o)) }; if (T.type === 'drop') c.passSide = T.s; else c.away = true;
    }
    T.show = s; shows.push(s);
  }
  /** The person who hailed: over to the door, in, and gone with the car. Runs on top of their own day. */
  function rider(s, t, o) {
    const c = s.c, u = t - s.t0, L = clipsOf(s.person); s.sx = o.x; s.sz = o.z; if (s.over || u < 0) return false; const d = Math.hypot(s.bx - s.x, s.bz - s.z), dir = Math.atan2(s.bx - s.x, s.bz - s.z), tw = clamp(d / 1.35, .5, 1.3); o.clip2 = null; o.mix = 0; o.hide = false; o.pin = true; o.gaze = null; o.gazeK = 0; o.lean = 0;
    if (s.type === 'jilt') { // nearly there, and it drives off
      const k = .55 * ss(0, tw, u), x = lerp(s.x, s.bx, k), z = lerp(s.z, s.bz, k), b = ss(5.0, 6.1, u); o.x = lerp(x, o.x, b); o.z = lerp(z, o.z, b); o.y = groundY(o.x, o.z); const y = s.yaw + wrap(dir - s.yaw) * ss(0, .3, u) + wrap(c.yaw - dir) * .4 * ss(1.4, 2.2, u); o.yaw = y + wrap(o.yaw - y) * b;
      if (u < tw) footing(o, L, 'walk', t, tw, u, d * k); else if (b > 0 && b < 1) footing(o, L, 'walk', t, 1.1, u - 5.0, Math.hypot(s.sx - x, s.sz - z) * b); else { o.clip = 'stand'; o.phase = t / L.stand.dur; once(o, L, ['angryArms', 'shrug', 'handStop', 'argue'], s.seed, u, 1.7); } return true;
    }
    if (c.claimed || c.loose || !c.on) { if (u < 1.35) { s.over = true; return false; } o.hide = true; s.lost = true; return true; }
    if (s.lost) { o.hide = true; return true; }
    if (u < 1.35) { beside(c, s.side, s.T.d, tmp); s.bx = tmp.x; s.bz = tmp.z; const k = ss(0, tw, u); o.x = lerp(s.x, s.bx, k); o.z = lerp(s.z, s.bz, k); o.y = groundY(o.x, o.z); o.yaw = s.yaw + wrap(dir - s.yaw) * ss(0, .3, u) + wrap(c.yaw - dir) * ss(tw - .25, tw + .3, u); footing(o, L, 'walk', t, tw, u, d * k); return true; }
    s.w.inCar = true; const seat = c.S.rear; if (u < 2.8) { halfway(o, c, s.side, seat, (u - 1.35) / 1.45, s.bx, s.bz, 'stand', 'seatPassenger', t, L); return true; }
    if (!c.near) { o.hide = true; return true; } sit(c, seat[0] * s.side, seat[1], seat[2], o); o.clip = 'seatPassenger'; o.phase = t / L.seatPassenger.dur; return true;
  }
  function getOut(s, t, o) {
    const c = s.c, L = clipsOf(s.person), seat = c.S.rear; if (t - s.t0 < 2.35 && (c.claimed || c.loose)) s.t0 = t - 2.35; const u = t - s.t0; if (!s.way && u >= .95) { if (!c.claimed && !c.loose) { beside(c, s.side, s.T.d, tmp); s.bx = tmp.x; s.bz = tmp.z; } s.way = wayOff(s.bx, s.bz, s.seed); } if (u < .95) { sit(c, seat[0] * s.side, seat[1], seat[2], o); o.clip = 'seatPassenger'; o.phase = t / L.seatPassenger.dur; return; }
    if (u < 2.35) { halfway(o, c, s.side, seat, 1 - (u - .95) / 1.4, s.bx, s.bz, 'stand', 'seatPassenger', t, L); s.yaw = o.yaw; return; } s.w.inCar = false; o.pin = u < 3.0; leave(s, u - 2.35, t, o, L);
  }
  /** The driver gets out at the red light. */
  function lookRound(s, t, o) {
    const c = s.c, u = t - s.t0, L = clipsOf(s.person), D = s.T.end - s.T.t, seat = c.S.seat, back = D - 2.35; o.pin = true;
    if (u < .5 || u > back + 1.4) { sit(c, seat[0], seat[1], seat[2], o); o.clip = 'seatDrive'; o.phase = t / L.seatDrive.dur; return; }
    if (u < 1.8) { halfway(o, c, 1, seat, 1 - (u - .5) / 1.3, s.bx, s.bz, 'stand', 'seatDrive', t, L); return; } if (u > back) { halfway(o, c, 1, seat, (u - back) / 1.4, s.bx, s.bz, 'stand', 'seatDrive', t, L); return; }
    const mad = s.T.angry, idle = mad ? 'stand' : 'look2' in L && s.seed % 2 ? 'look2' : 'look' in L ? 'look' : 'stand', w = ss(1.8, 2.3, u) * (1 - ss(back - .5, back, u)); o.x = s.bx; o.z = s.bz; o.y = groundY(s.bx, s.bz); o.yaw = c.yaw + (mad ? .35 : .15) * w; o.clip = 'stand'; o.phase = t / L.stand.dur; o.clip2 = idle; o.phase2 = t / L[idle].dur; o.mix = w;
    if (mad) once(o, L, ['angryArms', 'rage', 'argue'], s.seed, u, 2.0); if (mad && u > 5 && u < back) once(o, L, ['handStop', 'shrug', 'angryArms'], s.seed + 5, u, 5.1); else if (!mad && u > 4 && u < back - 1) once(o, L, ['stretch', 'shrug', 'scratch', 'lookUp'], s.seed, u, 4.1);
  }
  /** You take the wheel: whoever had it stands in the road, says what there is to say with both arms, and walks off. */
  function oust(c, who, side, t) {
    if (!who) return; who = known(who); at(c, side * (c.hw + .52), -1.7, tmp); const x = tmp.x, z = tmp.z, L = clipsOf(who), s = { type: 'oust', c, T: null, t0: t, seed: c.seed + side, side, over: false, person: who, yaw: c.yaw + (side > 0 ? -.4 : .4), way: wayOff(x, z, c.seed + side), sx: x, sz: z };
    s.w = { person: who, at(tt, o) { const u = tt - s.t0; if (u > 3.6) { leave(s, u - 3.6, tt, o, L); return; } o.x = x; o.z = z; o.y = groundY(x, z); o.yaw = s.yaw; o.clip = 'stand'; o.phase = tt / L.stand.dur; if (u < .9) once(o, L, ['startle', 'jumpBack', 'look'], s.seed, u, 0); else once(o, L, ['angryArms', 'handStop', 'argue', 'shrug'], s.seed, u, .9); } }; shows.push(s);
  }
  function tend(t, cam) { // who is done, and nobody sees them go
    let k = 0; for (const s of shows) {
      const u = t - s.t0, w = s.w; let end = s.over || u < -1; const gone = (x, z) => { const d = Math.hypot(x - cam.x, z - cam.z); return d > 70 || d > 14 && !seen(x, z, .6); };
      if (s.type === 'board') { if (u > 2.9 && !s.lost) s.c.guest = s.person; if (u > 20 && gone(s.sx, s.sz) && (s.lost || !s.c.near)) end = true; if (w.over !== s.fn) end = true; } else if (s.type === 'jilt') { if (u > 6.1 || w.over !== s.fn) end = true; }
      else if (s.type === 'driver') { if (u > s.T.end - s.T.t || s.c.claimed || s.c.loose) { end = true; s.c.away = false; } } else if (u > 9 && gone(w.x ?? s.bx ?? s.sx, w.z ?? s.bz ?? s.sz)) end = true;
      if (end) { w.inCar = false; if (w.over === s.fn && s.fn) w.over = null; if (s.type === 'driver') s.c.away = false; } else shows[k++] = s;
    } shows.length = k;
  }

  // ───────────────────────── for the rest of the game ─────────────────────────
  const near = (x, z, r) => { let best = null, far = r + 4; for (const c of cars) { if (c.claimed || c.kind === 'bus' || c.away || Math.abs(c.v) > 3) continue; const dx = x - c.x, dz = z - c.z; if (Math.abs(dx) + Math.abs(dz) > far + 6) continue; const s = Math.sin(c.yaw), k = Math.cos(c.yaw), l = Math.max(0, Math.abs(dx * s + dz * k) - c.hl), a = Math.max(0, Math.abs(dx * k - dz * s) - c.hw), d = Math.hypot(l, a); if (d < far && Math.hypot(dx, dz) < r + c.hl) { far = d; best = c; } } return best; };
  const find = (id) => { let c = byId.get(id); if (c) return c; const d = Number.isInteger(id) ? carById(id) : null; if (!d) return null; c = new Car(d.id, d.key, d, d.seed); byId.set(c.id, c); act.push(c); return c; }; // a friend drives one that has long left this screen's street
  ctx.traffic = {
    cars, nearest: near,
    claim(id) {
      const c = find(id); if (!c || c.claimed || c.kind === 'bus') return null; const moving = c.moves && !c.loose && c.on && c.near; let back = null; if (moving) back = backSeat(c); lift(c);
      if (moving) { try { oust(c, c.c.who, 1, now); oust(c, back, -1, now); } catch (e) { console.error(e); } } c.claimed = true; c.loose = false; c.on = true; c.lag = c.off = c.offT = 0; c.offU = 1; c.parked = false; c.y = groundY(c.x, c.z); c.pose.x = undefined; if (!cars.includes(c)) cars.push(c); return c;
    },
    pose(id, o) { const c = byId.get(id); if (!c || !c.claimed) return; c.x = o.x; c.z = o.z; c.y = o.y ?? groundY(o.x, o.z); c.yaw = o.yaw; c.pitch = o.pitch || 0; c.roll = o.roll || 0; c.steer = o.steer || 0; c.v = o.v || 0; c.pose.brake = o.brake ? 1 : 0; c.pose.door = o.door || 0; c.pose.horn = !!o.horn; if (c.pose.x === undefined) { c.pose.x = 1; c.fresh = true; } },
    release(id) { const c = byId.get(id); if (!c || !c.claimed) return; c.claimed = false; c.loose = true; c.parked = true; c.v = c.vv = 0; c.pitch = c.roll = 0; c.pose.brake = c.pose.door = 0; c.pose.horn = false; c.left = now; },
    people(t, push) {
      for (const c of close) {
        if (!c.c || c.claimed || c.loose || !c.on) continue; if (!c.man) { c.man = driver(c); c.can = 'seatDrive' in clipsOf(c.man.person); } if (!c.can) continue; if (!c.away) push(c.man);
        const p = backSeat(c); if (!p || !('seatWait' in clipsOf(p))) continue; let riding = false; for (const s of shows) if (s.c === c && s.type === 'board' && !s.over && !s.lost) riding = true; if (riding) continue; if (!c.mate) c.mate = passenger(c); c.mate.person = known(p); push(c.mate);
      }
      for (const s of shows) if (!s.fn) push(s.w);
      late.length = 0; for (const h of hazards) if (!h.mine) late.push(h); // cars of a scene report after our turn: seen next time
    },
  };

  // ───────────────────────── every frame ─────────────────────────
  ctx.tick((t, dt, camera) => {
    // The city's shadow map is drawn once, on the first frame. Stay out of it, or cars would leave shadows behind.
    if (frames < 2) { frames++; return; } const cam = camera.position, n = Math.floor(t / CYCLE); if (Math.abs(t - now) > 2) { for (const s of shows) { s.w.inCar = false; if (s.fn && s.w.over === s.fn) s.w.over = null; } shows.length = 0; for (const c of act) { if (c.R) for (const T of c.R.tracks) T.show = undefined; c.lag = 0; c.away = false; c.honkAt = 0; c.hornTill = c.evAt = c.eyeTill = c.flashTill = c.waitTill = c.tail = c.tap = c.ask = c.backTill = c.jTill = -9; c.actT = -99; c.then = c.pass = c.held = null; c.nice = c.sig = c.jx = c.jv = c.jt = 0; c.fresh = true; } } now = t; dt = clamp(dt, 0, .1);
    if (n !== cycle) { muster(n); ready = false; }
    // Plan ahead: everything that is missing now, a few milliseconds a frame; what the next light brings, in between.
    if (!ready) { const t0 = performance.now(); while (!(ready = !prepare(n)) && performance.now() - t0 < 9); } else if (++turn % 5 === 0) prepare(n + 1);
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); fr.setFromProjectionMatrix(pm);

    folk.length = alien.length = odd.length = 0; const P = ctx.player;
    for (const w of ctx.crowd?.list || []) if (w.x !== undefined && w.x > -6.35 && w.x < 5.35 && w.body && !w.inCar && Math.abs(w.z - cam.z) < 75) folk.push(w); if (P && P.on && !P.inside && P.x > -6.5 && P.x < 5.5 && (P.y || 0) < 1) folk.push(P);
    for (let i = 0; i < hazards.length + late.length; i++) { const h = i < hazards.length ? hazards[i] : late[i - hazards.length], c = h.mine ? h : byId.get(h.id); if (!h.mine && !(c && c.claimed && Math.abs(c.x - h.x) + Math.abs(c.z - h.z) < 8)) alien.push(h); }
    for (const c of act) if (c.on && c.odd) odd.push(c); for (const c of parked) if (c.claimed || c.loose) { odd.push(c); alien.push(c); }
    rogues.length = asks.length = 0; for (const c of act) if (c.claimed && c.on) rogues.push(c); else if (c.on && t - c.ask < .4 && t >= c.ask) asks.push(c); for (const c of parked) if (c.claimed) rogues.push(c); for (const r of rogues) { const v = Math.abs(r.v); if (dt > 0) r.dec += ((r.lastV - v) / dt - r.dec) * (1 - Math.exp(-dt * 10)); r.lastV = v; }
    for (const c of act) { if (c.claimed) continue; if (c.loose) { home(c, t, cam); continue; } drive(c, t, dt, cam); } for (const c of parked) if (c.loose) home(c, t, cam);

    for (const m of all) m.count = 0; close.length = 0; cars.length = 0; for (const c of parked) cars.push(c); for (const c of act) if (c.on) cars.push(c);
    for (const c of act) if (c.on && !c.claimed && !c.loose && c.R && c.R.tracks.length && Math.abs(c.z - cam.z) < 75) for (const T of c.R.tracks) if (T.i === c.c.i && T.show === undefined && c.e >= T.t) try { begin(c.R, T, c, t); } catch (e) { T.show = null; console.error(e); }
    tend(t, cam);
    for (const c of cars) { if (c.moves || c.claimed || c.loose) live(c, t, dt); if (c.claimed) draw(c, t, cam); } // the ones people sit in come first: there is not room for every car in pieces
    for (const c of cars) { if (!c.claimed) draw(c, t, cam); if (c.moves && !c.claimed && !c.loose && c.dist < 80 && (Math.abs(c.v) > .3 || c.horn && c.angry)) { c.mine = true; hazards.push(c); } }
    for (const m of all) { m.visible = m.count > 0; if (m.visible) m.instanceMatrix.needsUpdate = true; } if (lamps.count) lamps.instanceColor.needsUpdate = true;
  });
  /** A car somebody left in the street goes home when nobody is looking. */
  function home(c, t, cam) {
    c.v = 0; if (t - c.left < 20 && t >= c.left || Math.hypot(c.x - cam.x, c.z - cam.z) < 60 || seen(c.x, c.z, c.hl)) return;
    if (c.home) { if (Math.hypot(c.home.x - cam.x, c.home.z - cam.z) < 40 || seen(c.home.x, c.home.z, c.hl)) return; for (const h of cars) if (h !== c && Math.hypot(h.x - c.home.x, h.z - c.home.z) < 5.4) return; c.loose = false; c.parked = true; c.x = c.home.x; c.z = c.home.z; c.yaw = c.home.yaw; c.y = 0; c.steer = 0; c.doors.fill(0); stand(c); return; }
    if (wrapN(Math.floor(t / CYCLE) - c.c.p) > LAST) { c.loose = false; c.on = false; c.parked = false; return; } // its platoon has left; muster() clears it away
    if (!reference(c, t) || Math.hypot(c.rx - cam.x, c.rz - cam.z) < 50 || seen(c.rx, c.rz, c.hl) || bump(c, c.rx, c.rz, c.ryaw)) return; c.loose = false; c.parked = false; c.y = 0; c.fresh = true; c.empty = true; c.vv = Math.abs(c.rv); set(c, c.rx, c.rz, c.ryaw, c.rv);
  }

  // Solid for you, whichever way they stand. (Parked ones are in `collide` as well, until somebody moves them.)
  movers.push((t, p, r) => {
    for (const c of cars) {
      if (c.box || c.claimed && ctx.player?.inside && Math.abs(c.x - p.x) + Math.abs(c.z - p.z) < 1.5) continue; const dx = p.x - c.x, dz = p.z - c.z; if (Math.abs(dx) + Math.abs(dz) > c.hl + c.hw + r + 1) continue; const s = Math.sin(c.yaw), k = Math.cos(c.yaw), l = dx * s + dz * k, a = dx * k - dz * s, ol = c.hl + r - Math.abs(l), oa = c.hw + r - Math.abs(a); if (ol <= 0 || oa <= 0) continue;
      if (oa < ol) { const g = a < 0 ? -oa : oa; p.x += k * g; p.z -= s * g; } else { const g = l < 0 ? -ol : ol; p.x += s * g; p.z += k * g; }
    }
  });
}
