// VISITORS. Raccoons round the rubbish, now and then one strolling through the city, and very rarely the man in the Reaper costume.
//
// WIRING (play.js or main.js)
//   import { Visitors, registerVisitors } from './game/visitors.js';
//   1  registerVisitors(PEOPLE);                                before new Crowd(...). Adds raccoon:A..D and reaper:A..D; the crowd's cap may stay.
//   2  const visitors = new Visitors({ ctx, seed });            after every city part is built (it reads TRASH and ctx.collide). The same seed for a whole party.
//   3  visitors.update(t, dt, player, all);                     each frame before crowd.draw. t = shared clock, player = { x, z, yaw } (yaw 0 looks to -z),
//                                                               all = last frame's list for crowd.draw, so they make way for people. May be left out.
//   4  for (const v of visitors.list) all.push(v);              the list never changes length or order; whoever is away hides himself.
//   5  visitors.onShot(x, z, t);                                raccoons bolt, the Reaper jumps. Call it on every machine.
//   6  visitors.near(x, z, r) -> { kind: 'raccoon' | 'reaper', person, x, y, z, d } | null     the nearest one in sight. The object is reused.
//   7  brain.js dresses its costume figures from kinds whose name contains 'reaper': leave out 'reaper:' and 'raccoon:' there, as with 'stray:'.
//
// Who comes where, when, and what they do follows from (t, seed) alone. What a player sets off (freezing, ducking, bolting, being pointed at) is private:
// it stops that one visitor's own clock, plays over the plan, and afterwards the clock runs a little fast until it is level with the plan again.
import { rng } from '../kit.js';
import { AVE, AVE_GO, BOUNDS, BUILDINGS, CYCLE, LANES, STREETS, TKTS, WALK, crossZ, eastLine, groundY, westLine } from '../layout.js';
import { footCrossings } from '../city/ground.js';
import { TRASH } from '../city/trash.js';
import { DELIVERIES } from '../city/deliveries.js';
import { gust } from '../city/wind.js';
import { GROUPS } from '../paths.js';
import { RACCOONS } from '../raccoon.js';
import { REAPERS } from '../reaper.js';

const PI = Math.PI, TAU = PI * 2, DAY = 172800, LETTERS = 'ABCD';
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), lerp = (a, b, k) => a + (b - a) * k, mod = (a, n) => ((a % n) + n) % n;
const ss = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), dist = (a, b, c, d) => Math.hypot(a - c, b - d);
const footY = (x, z) => (groundY(x, z) * 2 + groundY(x + .2, z) + groundY(x - .2, z) + groundY(x, z + .22) + groundY(x, z - .22)) / 6; // eases over kerbs

export function registerVisitors(PEOPLE) {
  for (const L of LETTERS) { PEOPLE['raccoon:' + L] ??= RACCOONS['raccoon' + L]; PEOPLE['reaper:' + L] ??= REAPERS['reaper' + L]; }
}

// ═════════════════════════════════════════════ MOVING ═════════════════════════════════════════════
const RC = RACCOONS.raccoonA.clips, RP = REAPERS.reaperA.clips;
const gait = (C, clip, pose) => ({ clip, pose, stride: C[clip].travel, v: C[clip].travel / C[clip].dur });
const GAIT = { rc: { walk: gait(RC, 'walk', 'up'), sneak: gait(RC, 'sneak', 'up'), prowl: gait(RC, 'prowl', 'four'), scurry: gait(RC, 'scurry', 'four'), carry: gait(RC, 'carry', 'loot') }, rp: { walk: gait(RP, 'walk', 'up'), march: gait(RP, 'march', 'sho') } };
// Attitude each loop belongs to. up: standing; four: on all fours; rim: hanging in a bin; bin: looking out of it; hid: down inside; loot: hugging a bag; sho: scythe on the shoulder.
const POSE = { rc: { stand4: 'four', hiss: 'four', chaseTail: 'four', sit: 'sit', sleep: 'sleep', peek: 'bin', rummage: 'rim', rummageB: 'rim', carry: 'loot' }, rp: { carry: 'sho' } };
const IDLE = { rc: { up: 'stand', four: 'stand4', sit: 'sit', sleep: 'sleep', bin: 'peek', rim: 'rummage', loot: 'carry' }, rp: { up: 'stand', sho: 'carry' } };
const PACE = { rc: { up: 'walk', four: 'prowl', loot: 'carry' }, rp: { up: 'walk', sho: 'march' } };
// Other takes of the same thing. A pen never writes the same one twice in a row.
const TAKES = { rc: { rummage: ['rummage', 'rummageB'], scratchEar: ['scratchEar', 'scratchBelly'] }, rp: { turnHead: ['turnHead', 'turnHeadL'] } };
// Two raccoons side by side never do the same thing: whoever starts second does something else of the same attitude, or the same half a round later.
const ELSE = { up: ['look', 'eat', 'washHands', 'scratchEar', 'stand', 'scratchBelly', 'alert', 'laugh'], rim: ['rummage', 'rummageB'] }, SWAP = new Set([...ELSE.up, 'dance', ...ELSE.rim]);
// Room a raccoon takes up: a rod along his body this far before and behind his feet, .24 thick all round. FIRM: tied to a bin or a sack, so the others give way.
const LONG = { up: .06, four: .21, loot: .06, sit: .02, sleep: .08, bin: .10, hid: .10, rim: .28 }, FIRM = new Set(['digBag', 'climbOut', 'climbIn', 'popUp', 'steal', 'rummage', 'rummageB', 'peek']), GIRTH = .24, TAIL = .16;
const HELD = new Set(['beckon', 'tapStaff', 'loom', 'wave', 'pose', 'dance', 'laugh', 'shiver', 'leanStaff', 'doze']); // the Reaper's loops in a pose of their own: slow fades in and out
const SINK = .28; // hidden raccoons sit this much lower than the clip has them, so no ear shows above the rubbish

const _a = { x: 0, z: 0 }, _b = { x: 0, z: 0 };
class Way {
  constructor(line) { // corners are rounded a little
    const L = [line[0]]; for (const p of line) { const q = L[L.length - 1]; if (dist(p[0], p[1], q[0], q[1]) > .04) L.push(p); }
    const P = [L[0]];
    for (let i = 1; i < L.length - 1; i++) {
      const a = L[i - 1], m = L[i], b = L[i + 1], l = dist(a[0], a[1], m[0], m[1]), n = dist(b[0], b[1], m[0], m[1]), c = Math.min(.7, l * .45, n * .45), p = [m[0] + (a[0] - m[0]) / l * c, m[1] + (a[1] - m[1]) / l * c], q = [m[0] + (b[0] - m[0]) / n * c, m[1] + (b[1] - m[1]) / n * c];
      for (let k = 0; k <= 4; k++) { const t = k / 4, u = (1 - t) * (1 - t), v = 2 * t * (1 - t), w = t * t; P.push([p[0] * u + m[0] * v + q[0] * w, p[1] * u + m[1] * v + q[1] * w]); }
    }
    if (L.length > 1) P.push(L[L.length - 1]);
    this.P = P; this.c = [0]; for (let i = 1; i < P.length; i++) this.c.push(this.c[i - 1] + dist(P[i][0], P[i][1], P[i - 1][0], P[i - 1][1])); this.len = this.c[P.length - 1];
  }
  at(s, o) {
    const c = this.c, P = this.P; if (P.length < 2) { o.x = P[0][0]; o.z = P[0][1]; return o; }
    s = clamp(s, 0, this.len); let i = 0; while (i < P.length - 2 && c[i + 1] < s) i++; const k = (s - c[i]) / (c[i + 1] - c[i] || 1e-6); o.x = lerp(P[i][0], P[i + 1][0], k); o.z = lerp(P[i][1], P[i + 1][1], k); return o;
  }
  dir(s) { this.at(s - .22, _a); this.at(s + .24, _b); return Math.atan2(_b.x - _a.x, _b.z - _a.z); }
}
/** Splits a line so that its last d metres stand alone. */
function cut(line, d) {
  let left = d; for (let i = line.length - 1; i > 0; i--) {
    const a = line[i - 1], b = line[i], l = dist(a[0], a[1], b[0], b[1]);
    if (l > left) { const k = 1 - left / l, m = [lerp(a[0], b[0], k), lerp(a[1], b[1], k)]; return [[...line.slice(0, i), m], [m, ...line.slice(i)]]; } left -= l;
  } return [[line[0]], line];
}
const back = (line) => line.slice().reverse();

/** Metres gone after k seconds: soft start, steady, soft stop. */
const gone = (g, k) => (k <= 0 ? 0 : k >= g.T ? g.D : k < g.A ? g.v * k * k / (2 * g.A) : k > g.T - g.A ? g.D - g.v * (g.T - k) * (g.T - k) / (2 * g.A) : g.v * (k - g.A / 2));
function phaseAt(g, k) {
  if (g.fix) return 0; if (g.way) return g.ph + gone(g, k) / g.stride; if (g.turn) return g.ph + g.turn * ss(0, g.T, k);
  if (g.once) { const p = clamp(k / g.T); return g.rev ? 1 - p : p; }
  return g.ph + (g.clip === 'chaseTail' ? Math.min(k, g.T) : k + g.ex) / g.dur;
}
/** What one visitor does from beginning to end: a row of pieces, each fading in over the one before. */
class Track {
  constructor() { this.q = []; this.T = 0; this.i = 0; this.pre = null; }
  at(u, o) {
    const q = this.q; let i = Math.min(this.i, q.length - 1); while (i > 0 && q[i].t > u) i--; while (i < q.length - 1 && q[i + 1].t <= u) i++; this.i = i;
    const g = q[i], k = Math.max(0, u - g.t); o.clip = g.clip; o.phase = phaseAt(g, k); o.clip2 = null; o.phase2 = 0; o.mix = 0;
    if (g.way) { const s = gone(g, k); g.way.at(s, o); o.y = footY(o.x, o.z); o.yaw = g.w0 + wrap(g.way.dir(s) - g.w0) * ss(0, .4, k); }
    else { const m = g.mv > 0 ? ss(0, g.mv, k) : 1; o.x = lerp(g.x0, g.x1, m); o.y = lerp(g.y0, g.y1, m) + g.hop * 4 * m * (1 - m); o.z = lerp(g.z0, g.z1, m); o.yaw = g.w0 + g.dw * ss(0, g.tw, k); }
    if (k < g.fade) { const p = i ? q[i - 1] : this.pre; if (p) { o.clip2 = p.clip; o.phase2 = i ? phaseAt(p, u - p.t) : p.ph; o.mix = 1 - ss(0, g.fade, k); } }
    return g;
  }
}

/** Writes a Track. Knows where he is and in what attitude, and never skips a transition. */
class Pen {
  constructor(kind, s, r, k = 1, size = 1) {
    this.kind = kind; this.C = kind === 'rc' ? RC : RP; this.r = r; this.k = k; this.size = size; this.tr = new Track(); this.t = 0; this.x = s.x; this.z = s.z; this.y = s.y ?? footY(s.x, s.z); this.yaw = s.yaw || 0; this.pose = s.pose || 'up';
    this.foot = s.foot || null; this.rs = s.rs || null; this.binY = s.binY ?? this.y; this.sp = null; this.done = false; this.was = {}; if (s.clip) this.tr.pre = { clip: s.clip, ph: s.phase };
  }
  get last() { return this.tr.q[this.tr.q.length - 1]; }
  add(clip, T, o) {
    const c = this.C[clip], p = this.last, g = {
      t: this.t, T, clip, dur: c.dur / this.k, once: !!c.once, ph: 0, ex: 0, fade: .3, x0: this.x, y0: this.y, z0: this.z, x1: this.x, y1: this.y, z1: this.z, w0: this.yaw, dw: 0, tw: T, mv: 0, hop: 0,
      way: null, turn: 0, fix: false, rev: false, stride: 1, v: 0, A: 0, D: 0, pose: this.pose, foot: this.foot, rs: this.rs, binY: this.binY, safe: false, cross: false, hold: false, ...o,
    };
    if (p && p.clip === clip && !g.once) { g.ph = phaseAt(p, p.T); g.fade = 0; } else g.fade = this.soft(g.fade);
    g.fade = Math.min(g.fade, T * .9); this.tr.q.push(g); this.t += T; this.tr.T = this.t; this.x = g.x1; this.y = g.y1; this.z = g.z1; this.yaw = g.w0 + g.dw; return this;
  }
  once(clip) { if (!this.C[clip]) return this; if (this.pose !== 'up') this.be('up'); return this.add(clip, this.C[clip].dur / this.k, { fade: this.soft(.22) }); }
  step(clip) { return this.add(clip, this.C[clip].dur / this.k, { fade: this.soft(.2) }); }
  /** One of the things he does down on all fours, and stays there. */
  fours(clip) { if (!this.C[clip]) return this; this.be('four'); return this.step(clip); }
  soft(f) { const p = this.last || this.tr.pre; return this.kind === 'rp' && p && HELD.has(p.clip) ? Math.max(f, .42) : f; }
  take(clip) { const F = TAKES[this.kind][clip]; if (!F) return clip; const L = F.filter((c) => this.C[c] && c !== this.was[clip]), c = L.length ? L[Math.floor(this.r() * L.length)] : clip; return (this.was[clip] = c); }
  loop(clip, T) {
    if (!this.C[clip]) clip = IDLE[this.kind][this.pose] || 'stand';
    if (TAKES[this.kind][clip]) { if (this.kind === 'rc') while (T > 7.5) { const a = 3.4 + this.r() * 2.6; this.loop(clip, a); T -= a; } clip = this.take(clip); }
    this.be(POSE[this.kind][clip] || 'up'); if (clip === 'chaseTail') { const d = this.C[clip].dur / this.k; T = Math.max(1, Math.round(T / d)) * d; }
    return this.add(clip, T, { safe: true, fade: this.kind === 'rp' ? .45 : .32 });
  }
  hid(T) { return this.add('popUp', T, { fix: true, fade: 0, y1: this.binY - SINK, mv: .5 }); }
  /** Into another attitude, by the clips made for it. */
  be(p) {
    const a = this.pose; if (a === p) return this;
    if (a === 'hid') { if (p !== 'bin') return this.be('bin').be(p); this.pose = 'bin'; return this.add('popUp', .7 / this.k, { fade: 0, y1: this.binY, mv: .4 }); }
    if (a === 'bin' && p === 'hid') { this.pose = 'hid'; return this.add('popUp', .5, { rev: true, fade: .14 }).hid(.6); }
    if (a === 'sit' && p === 'sleep') { this.pose = p; return this.add('sleep', 1.6, { fade: 1.1 }); }
    if (a === 'sleep') { this.pose = 'sit'; this.add('sit', 1.1, { fade: .8 }); return this.be(p); }
    if (p === 'sleep') return this.be('sit').be('sleep');
    if (a !== 'up' && p !== 'up') return this.be('up').be(p);
    if (p === 'up') {
      this.pose = 'up';
      if (a === 'four') return this.step('toUpright'); if (a === 'sit') return this.step('standUp'); if (a === 'sho') return this.step('shoulderDown');
      if (a === 'loot') return this.add('eat', 1.6, { fade: .5 });
      if (a === 'rim') { const f = this.foot; return this.add('stand', .75, { fade: .5, x1: f.x, y1: footY(f.x, f.z), z1: f.z, mv: .5 }); }
      const s = this.size * RC.climbOut.travel; this.step('climbOut'); this.x += Math.sin(this.yaw) * s; this.z += Math.cos(this.yaw) * s; this.y = footY(this.x, this.z); this.add('stand', .6, { fade: 0 }); return this.r() < .5 ? this.once('shake') : this; // out of the bin, and the crumbs out of the fur
    }
    if (p === 'rim') { const s = this.rs; if (!s) return this; this.foot = { x: this.x, z: this.z }; this.pose = p; return this.add('rummage', .9, { fade: .55, x1: s.x, y1: s.y, z1: s.z, mv: .55, hop: .05 }); }
    this.pose = p; if (p === 'four') return this.step('toFours'); if (p === 'sit') return this.step('sitDown'); if (p === 'sho') return this.step('shoulderUp'); if (p === 'loot') return this.step('steal'); this.pose = a; return this;
  }
  /** Head first into the bin; pk is the place he will look out from. */
  dive(pk) {
    this.be('up'); this.step('climbIn'); this.x = pk.x; this.z = pk.z; this.y = this.binY = pk.y; this.pose = 'hid'; this.hid(.6); this.yaw = pk.yaw; return this.hid(.2);
  }
  turnTo(yaw) {
    const d = wrap(yaw - this.yaw), a = Math.abs(d), rp = this.kind === 'rp', K = this.kind; if (a < .004) return this;
    if (this.pose !== 'loot' && !PACE[K][this.pose]) this.be('up');
    if (a < .3) return this.pose === 'loot' ? this.add('carry', .4, { dw: d, tw: .4, turn: .3 }) : this.add(IDLE[K][this.pose], .5, { dw: d, tw: .42 });
    return this.add(PACE[K][this.pose], a / (rp ? 1.1 : 2.9) + .3, { dw: d, turn: a * (rp ? .6 : .55) });
  }
  face(x, z) { return this.turnTo(Math.atan2(x - this.x, z - this.z)); }
  go(line, how) {
    const G = GAIT[this.kind][how]; this.be(G.pose); const w = new Way([[this.x, this.z], ...line]); if (w.len < .1) return this;
    const d = w.dir(0); if (Math.abs(wrap(d - this.yaw)) > .7) this.turnTo(d);
    let v = G.v * this.k, A = .35, T = w.len / v + A; if (w.len < v * A) { v = w.len / A; T = 2 * A; } const e = w.P[w.P.length - 1];
    return this.add(G.clip, T, { way: w, stride: G.stride * this.size, v, A, D: w.len, x1: e[0], z1: e[1], y1: footY(e[0], e[1]), dw: wrap(w.dir(w.len) - this.yaw), safe: true, fade: .28 });
  }
  wait(T) {
    const r = this.r, up = this.pose === 'up'; if (this.pose === 'hid') return this.hid(T);
    while (T > .05) {
      let a = Math.min(T, 2.6 + r() * 2.8); if (T - a < 1.2) a = T; const was = this.last && this.last.clip, u = r();
      let c = IDLE[this.kind][this.pose]; const y = up && u > .90 ? (this.kind === 'rc' ? 'yawn' : 'nod') : null, q = y && this.C[y] ? this.C[y].dur / this.k : 0; if (q && was !== y && T > q + 1.2) { this.once(y); T -= q; continue; }
      if (up && this.kind === 'rc') c = u < .45 ? 'look' : u < .58 && a > 2 ? 'scratchEar' : 'stand'; else if (up) c = u < .3 && a > 4 ? 'turnHead' : u < .42 && a > 3 && this.C.leanStaff ? 'leanStaff' : 'stand'; if (up && c === was) c = c === 'stand' ? (this.kind === 'rc' ? 'look' : 'turnHead') : 'stand';
      this.loop(c, a); T -= a;
    } return this;
  }
  until(t) { return t > this.t + .1 ? this.wait(t - this.t) : this; }
}

// ═════════════════════════════════════════════ FINDING THE WAY ═════════════════════════════════════════════
const GX = -66, GZ = -238, GW = 146, GH = 490;
// Groups who stand about (paths.js): [x, z, clear radius].
const STANDERS = GROUPS.map(([x, z, n]) => [x, z, n === 1 ? .7 : n === 2 ? 1.1 : n === 3 ? 1.5 : 1.8]);
const EDGES = Object.values(BUILDINGS).map(({ poly }) => poly.map((a, i) => { const b = poly[(i + 1) % poly.length], l = dist(a[0], a[1], b[0], b[1]); return [a[0], a[1], -(b[1] - a[1]) / l, (b[0] - a[0]) / l]; }));
/** Is there a building between the two points? */
function walled(ax, az, bx, bz) {
  for (const E of EDGES) { let t0 = 0, t1 = 1; for (const e of E) { const p = (ax - e[0]) * e[2] + (az - e[1]) * e[3], q = (bx - e[0]) * e[2] + (bz - e[1]) * e[3]; if (p > 0 && q > 0) { t1 = -1; break; } if (p > 0) t0 = Math.max(t0, p / (p - q)); else if (q > 0) t1 = Math.min(t1, p / (p - q)); } if (t1 > t0 + 1e-6) return true; } return false;
}
const _l = { d: 0, x: 0, z: 0 };
/** Nearest walking lane: d = metres outside its edge (negative inside), x z = its middle there. */
function laneAt(x, z) {
  _l.d = 1e9; for (const [, L, half] of LANES) for (let i = 0; i < L.length - 1; i++) { const a = L[i], b = L[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], k = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)), px = a[0] + dx * k, pz = a[1] + dz * k, d = dist(x, z, px, pz) - half; if (d < _l.d) { _l.d = d; _l.x = px; _l.z = pz; } }
  return _l;
}

class Nav {
  constructor(collide) {
    this.col = collide; const n = GW * GH; this.solid = [new Uint8Array(n), new Uint8Array(n)]; this.w = new Float32Array(n); this.g = new Float32Array(n); this.from = new Int32Array(n); this.mark = new Int32Array(n); this.gen = 0; this.hk = []; this.hi = []; this.p = { x: 0, z: 0 };
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const x = GX + i + .5, z = GZ + j + .5, k = j * GW + i, st = STREETS.find((s) => Math.abs(z - s.z) < s.half); let no = x > AVE.x0 - .1 && x < AVE.x1 + .1 || x < BOUNDS.xMin + 2 || x > BOUNDS.xMax - 2;
      if (!no && !st && (x < westLine(z) + .3 || x > eastLine(z) - .3)) no = true;
      if (!no && x > TKTS.x0 - .5 && x < TKTS.x1 + .5 && z < TKTS.zFront + .4 && z > TKTS.zBack - .5) no = true;
      if (!no && STANDERS.some((s) => dist(x, z, s[0], s[1]) < s[2] + .1)) no = true;
      if (no || !this.clear(x, z, .3)) { this.solid[0][k] = this.solid[1][k] = 1; continue; } if (!this.clear(x, z, .95)) this.solid[1][k] = 1;
      this.w[k] = 1 + (laneAt(x, z).d < 0 ? 1.6 : 0) + (st && Math.abs(z - st.z) < st.road ? 12 : 0);
    }
    // Round the corner in every side street: out of sight of the square. big: wide enough for a scythe.
    this.nooks = []; STREETS.forEach((s, i) => { for (const side of [-1, 1]) for (const sd of [-1, 1]) {
      const zc = s.z + sd * (s.road + s.half) / 2, x0 = side < 0 ? westLine(s.z + sd * s.half) : eastLine(s.z + sd * s.half); let hit = null; if (Math.abs(zc) > 236) continue;
      for (const big of [1, 0]) for (let k = 0; k < 9 && !hit; k++) for (const o of [0, .6, -.6]) { const x = x0 + side * (6.5 + k), c = this.cell(x, zc + o); if (!hit && c >= 0 && !this.solid[big][c]) hit = { x: GX + c % GW + .5, z: GZ + Math.floor(c / GW) + .5, side, block: sd > 0 ? i : i - 1, sd, st: i, big: !!big }; }
      if (hit) this.nooks.push(hit);
    } });
    this.stages = this.places();
  }
  clear(x, z, r) { const p = this.p; p.x = x; p.z = z; this.col.resolve(p, r); return Math.abs(p.x - x) + Math.abs(p.z - z) < 1e-3; }
  cell(x, z) { const i = Math.floor(x - GX), j = Math.floor(z - GZ); return i < 0 || j < 0 || i >= GW || j >= GH ? -1 : j * GW + i; }
  free(x, z, big) { let best = -1, bd = 1e9; for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const k = this.cell(x + i, z + j); if (k < 0 || this.solid[big][k]) continue; const d = dist(GX + k % GW + .5, GZ + Math.floor(k / GW) + .5, x, z); if (d < bd) { bd = d; best = k; } } return bd < 2.8 ? best : -1; }
  /** Straight and free? The first and last bit are taken on trust: he may be standing against something. */
  sight(ax, az, bx, bz, r, max = 1e9, ends = .35) {
    const l = dist(ax, az, bx, bz), n = Math.ceil(l / .22); for (let i = 0; i <= n; i++) { const d = l * i / n; if (d < ends || l - d < ends) continue; const x = lerp(ax, bx, i / n), z = lerp(az, bz, i / n); if (x > AVE.x0 && x < AVE.x1 || !this.clear(x, z, r)) return false; if (max < 1e8) { const k = this.cell(x, z); if (k < 0 || this.w[k] > max || this.solid[0][k]) return false; } } return true;
  }
  push(k, v) { const K = this.hk, I = this.hi; let i = K.length; K.push(k); I.push(v); while (i) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; I[i] = I[p]; i = p; } K[i] = k; I[i] = v; }
  pop() { const K = this.hk, I = this.hi, top = I[0], k = K.pop(), v = I.pop(), n = K.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; I[i] = I[c]; i = c; } K[i] = k; I[i] = v; } return top; }
  /** [[x,z],...] from a to b, or null. Never over the avenue. */
  path(ax, az, bx, bz, big = 0) {
    const s = this.free(ax, az, big), e = this.free(bx, bz, big); if (s < 0 || e < 0) return null; const S = this.solid[big], gen = ++this.gen, ex = e % GW, ej = Math.floor(e / GW); this.hk.length = this.hi.length = 0;
    this.g[s] = 0; this.from[s] = -1; this.mark[s] = gen; this.push(0, s); let ok = false, left = 30000;
    while (this.hk.length && left--) {
      const k = this.pop(); if (k === e) { ok = true; break; } const i = k % GW, j = Math.floor(k / GW), g = this.g[k];
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        if (!a && !b || i + a < 0 || i + a >= GW || j + b < 0 || j + b >= GH) continue; const m = k + a + b * GW; if (S[m] || a && b && (S[k + a] || S[k + b * GW])) continue;
        const c = g + (a && b ? 1.414 : 1) * (this.w[m] + this.w[k]) / 2; if (this.mark[m] === gen && this.g[m] <= c) continue; this.mark[m] = gen; this.g[m] = c; this.from[m] = k; const dx = Math.abs(i + a - ex), dz = Math.abs(j + b - ej); this.push(c + Math.max(dx, dz) + .414 * Math.min(dx, dz), m);
      }
    }
    if (!ok) return null; const C = []; for (let k = e; k >= 0; k = this.from[k]) C.push(k); C.reverse(); const P = C.map((k) => [GX + k % GW + .5, GZ + Math.floor(k / GW) + .5]), out = [[ax, az]], r = big ? .85 : .26; let i = 0;
    while (i < P.length - 1) { let j = Math.min(P.length - 1, i + 14); for (; j > i + 1; j--) { let top = 0; for (let q = i; q <= j; q++) top = Math.max(top, this.w[C[q]]); if (this.sight(P[i][0], P[i][1], P[j][0], P[j][1], r, top + .01, 0)) break; } if (i > 0) out.push(P[i]); i = j; }
    if (P.length > 2) out.push(P[P.length - 1]); out.push([bx, bz]); return out;
  }
  /** Where a man with a scythe may stop: beside the flow, clear of everything. A few on each block and side. */
  places() {
    const out = []; for (let b = 0; b < STREETS.length - 1; b++) for (const side of [-1, 1]) {
      const A = STREETS[b], B = STREETS[b + 1], L = [];
      for (let z = Math.ceil(A.z + A.half) + .5; z < B.z - B.half; z++) for (let i = 0; i < GW; i++) {
        const x = GX + i + .5, k = this.cell(x, z); if (Math.sign(x) !== side || k < 0 || this.solid[1][k]) continue; const l = laneAt(x, z); if (l.d < .35 || l.d > 3.2) continue;
        L.push({ x, z, side, block: b, lx: l.x, lz: l.z, d: l.d, wall: Math.min(x - westLine(z), eastLine(z) - x), q: Math.abs(l.d - 1.2) + rng(i * 517 + Math.round(z * 2) * 31 + 7)() * 1.6 });
      }
      L.sort((p, q) => p.q - q.q); const got = []; for (const p of L) if (got.length < 3 && got.every((q) => dist(p.x, p.z, q.x, q.z) > 12)) got.push(p);
      for (const p of got) { p.i = out.length; p.roomy = p.d > 1.9; for (let a = 0; a < 8 && p.roomy; a++) p.roomy = this.clear(p.x + Math.sin(a * PI / 4) * 1.3, p.z + Math.cos(a * PI / 4) * 1.3, .85); out.push(p); }
    } return out;
  }
}

// ═════════════════════════════════════════════ RACCOONS AT THE BINS ═════════════════════════════════════════════
/** From one place beside the bin to another, round it if need be. Returns the points after the start. */
function round(nav, site, ax, az, bx, bz) {
  if (nav.sight(ax, az, bx, bz, .16)) return [[bx, bz]]; let best = null, bl = 1e9; const M = site.mids;
  for (const m of M) { if (!nav.sight(ax, az, m[0], m[1], .16)) continue; const l = dist(ax, az, m[0], m[1]); if (nav.sight(m[0], m[1], bx, bz, .16)) { const d = l + dist(m[0], m[1], bx, bz); if (d < bl) { bl = d; best = [m, [bx, bz]]; } } else for (const q of M) { const d = l + dist(m[0], m[1], q[0], q[1]) + dist(q[0], q[1], bx, bz); if (q !== m && d < bl && nav.sight(m[0], m[1], q[0], q[1], .16) && nav.sight(q[0], q[1], bx, bz, .16)) { bl = d; best = [m, q, [bx, bz]]; } } }
  return best || [[bx, bz]];
}
/** Ways to come and go. pts run from out of sight to beside the bin. */
function openSite(nav, site) {
  const s = site.s, R = s.spots.routes, doors = [], ring = []; site.mids = [];
  for (const q of R) if (q.side !== 'behind') { const e = q.pts[q.pts.length - 1]; site.mids.push(e); const w = new Way(back(q.pts)); for (const d of [0, .85, 1.7, 2.5]) if (d <= w.len) { w.at(d, _a); ring.push({ x: _a.x, z: _a.z, yaw: Math.atan2(s.x - _a.x, s.z - _a.z) }); } }
  for (const p of s.spots.stand) if (site.mids.every((m) => dist(m[0], m[1], p.x, p.z) > .4)) site.mids.push([p.x, p.z]); site.ring = ring;
  const used = new Set();
  for (const q of R) {
    if (q.side === 'behind') { if (s.rim >= .9 || s.kind === 'heap') doors.push({ kind: 'behind', pts: q.pts }); continue; }
    const f = q.pts[0], N = nav.nooks.filter((n) => n.side === Math.sign(s.x) && !used.has(n) && Math.abs(n.z - f[1]) < 50).sort((a, b) => dist(a.x, a.z, f[0], f[1]) - dist(b.x, b.z, f[0], f[1])).slice(0, 2);
    for (const n of N) { const p = nav.path(n.x, n.z, f[0], f[1]); if (!p || new Way(p).len > 55) continue; used.add(n); doors.push({ kind: 'corner', pts: [...p, ...q.pts.slice(1)] }); break; }
  }
  site.doors = doors;
}

/** One little scene: who is in it and the words of the stage directions below. */
class Scene {
  constructor(nav, site, seed, n) { this.nav = nav; this.site = site; this.r = rng(seed); this.count = n; this.P = []; this.d = Math.floor(this.r() * 8); this.inside = null; this.off = Math.floor(this.r() * 4); this.held = []; }
  /** Who stands where until when. The parts are written one after another but played at the same time, so a place counts as taken until its owner has left it. */
  keep(p, c) { if (p.at0) p.at0.b = p.t; p.at0 = c ? { p, x: c.x, z: c.z, b: Infinity } : null; if (c) this.held.push(p.at0); }
  n(a, b) { return a + this.r() * (b - a); }
  odds(p) { return this.r() < p; }
  one(...a) { return a[Math.floor(this.r() * a.length)]; }
  /** Someone arrives, t seconds into the scene: out of the bin ('bin') or from behind it or round a corner. */
  in(how, t = 0) {
    const s = this.site.s, r = this.r, k = this.n(.9, 1.13), size = this.n(.96, 1.04); let p;
    if (how === 'bin' && s.climb && !this.inside) { const e = s.spots.peek[0]; p = new Pen('rc', { x: e.x, y: e.y - SINK, z: e.z, yaw: e.yaw, pose: 'hid', binY: e.y }, r, k, size); p.t = t; p.hid(.6); this.inside = p; }
    else {
      const D = this.site.doors, d = D[this.d++ % D.length], a = d.pts[0], b = d.pts[1]; p = new Pen('rc', { x: a[0], z: a[1], yaw: Math.atan2(b[0] - a[0], b[1] - a[1]), pose: 'four' }, r, k, size); p.t = t; p.door = d;
      if (d.kind === 'behind') { p.loop('stand4', this.n(.8, 1.6)); p.go(d.pts.slice(1), 'prowl'); }
      else { const [far, near] = cut(d.pts, this.n(1, 2.2)); p.go(far.slice(1), 'scurry'); if (this.odds(.6)) p.loop('stand4', this.n(.9, 2.4)); p.go(near.slice(1), this.odds(.6) ? 'sneak' : 'prowl'); }
    }
    p.tr.t0 = t; this.P.push(p); return p;
  }
  /** Best free place of a kind. */
  spot(p, type) {
    const S = this.site.s.spots, L = type === 'dig' ? S.digBag : type === 'rim' ? S.rummage : type === 'sleep' ? [...S.sleep, ...this.site.ring] : type === 'sit' ? [...S.sit, ...this.site.ring] : [...S.stand, ...S.eat, ...this.site.ring]; let best = null, bc = 1e9;
    for (const c of L) { if (this.held.some((h) => h.p !== p && h.b > p.t - .5 && dist(h.x, h.z, c.x, c.z) < .74) || this.P.some((q) => q !== p && (q.sp ? dist(q.sp.x, q.sp.z, c.x, c.z) < .74 : !q.done && q.pose !== 'hid' && q.pose !== 'bin' && dist(q.x, q.z, c.x, c.z) < .6))) continue; const q = this.r() * 1.1 + dist(p.x, p.z, c.x, c.z) * .22 + Math.max(0, .15 - laneAt(c.x, c.z).d) * 4; if (q < bc) { bc = q; best = c; } }
    return best;
  }
  /** Goes to a free place of that kind; false if there is none. */
  to(p, type = 'stand', how) {
    if (this.inside === p) { p.be('up'); this.inside = null; } p.be(p.pose === 'four' ? 'four' : 'up'); p.sp = null; const c = this.spot(p, type); if (!c) { p.sp = { x: p.x, z: p.z }; this.keep(p, p.sp); return false; } p.sp = c; this.keep(p, c);
    const G = how || this.one('sneak', 'walk', 'walk', 'prowl'), food = type === 'dig' || type === 'rim';
    if (food) { const q = type === 'rim' ? .42 : .34, f = [c.x - Math.sin(c.yaw) * q, c.z - Math.cos(c.yaw) * q]; p.go(round(this.nav, this.site, p.x, p.z, f[0], f[1]), G); p.be('up'); p.turnTo(c.yaw); if (type === 'rim') p.rs = c; else p.go([[c.x, c.z]], 'sneak').turnTo(c.yaw); }
    else { p.go(round(this.nav, this.site, p.x, p.z, c.x, c.z), G); p.turnTo(c.yaw + this.n(-.25, .25)); } return true;
  }
  /** After something to eat: hanging in the bin, tugging at a sack, or nosing about. */
  forage(p, T, how) {
    const S = this.site.s.spots, rim = S.rummage.length && (!S.digBag.length || this.odds(.6)); if (this.to(p, rim ? 'rim' : 'dig', how) || this.to(p, rim ? 'dig' : 'rim', how)) { p.loop(p.sp && S.rummage.includes(p.sp) ? 'rummage' : 'digBag', T); return true; }
    this.to(p, 'stand', how); p.loop('stand4', T); return false;
  }
  /** Leaves by a door, away from the others if he can. */
  out(p, how = 'scurry', other = false) {
    if (p.done) return; if (p === this.inside) { if (this.odds(.5) || !this.site.doors.length) { p.be('hid').hid(1); p.done = true; return; } p.be('up'); this.inside = null; }
    const D = this.site.doors; let d = other ? D[this.d++ % D.length] : p.door || D[this.d++ % D.length]; if (!d) { p.done = true; return; } if (other && d === p.door && D.length > 1) d = D[this.d++ % D.length];
    if (p.pose === 'loot') { how = 'carry'; for (const e of D) if (new Way(e.pts).len < new Way(d.pts).len) d = e; } else p.be(GAIT.rc[how].pose === 'four' ? 'four' : 'up'); // a bag is slow going: the short way
    this.keep(p, null); p.sp = null; p.done = true; const L = back(d.pts), all = [[p.x, p.z], ...round(this.nav, this.site, p.x, p.z, L[0][0], L[0][1]), ...L.slice(1)], len = new Way(all).len;
    if (how !== 'carry' && how !== 'scurry' && len > 8) { const [a, b] = cut(all, len - this.n(3, 6)); p.go(a.slice(1), how).go(b.slice(1), 'scurry'); } else p.go(all.slice(1), how); // unhurried at first, then off
    p.loop(p.pose === 'loot' ? 'eat' : p.pose === 'four' ? 'stand4' : 'look', 1);
  }
  hideIn(p) { const S = this.site.s.spots; if (this.inside || !S.climbIn.length) return false; const c = S.climbIn[0]; p.be('up'); this.keep(p, null); p.sp = null; p.go(round(this.nav, this.site, p.x, p.z, c.x, c.z), 'sneak').turnTo(c.yaw).dive(S.peek[0]); this.inside = p; return true; }
  meet(...L) { const T = Math.max(...L.map((p) => p.t)); for (const p of L) p.until(T); return T; }
  /** Everyone comes in one after another and finds a place. */
  troop(n = this.count, gap = 1.4) { const L = []; let t = 0; for (let i = 0; i < n; i++) { const p = this.in(null, t); this.to(p); L.push(p); t += this.n(gap * .6, gap * 1.6); } return L; }
  /** All away at slightly different moments. dash: every which way. */
  away(dash = false) { for (const p of this.P) if (!p.done) { p.until(p.t + this.n(.1, dash ? .9 : 4)); this.out(p, dash || this.odds(.5) ? 'scurry' : 'prowl', dash); } }
}

// need: climb = a bin to sit in, food = something to dig in. min, max: how many take part.
const SCRIPTS = [
  { id: 'late snack', min: 1, max: 1, need: 'food', play(S) { const p = S.in(); S.to(p); p.wait(S.n(1.5, 4)); S.forage(p, S.n(8, 17)); if (S.odds(.5)) { p.be('up'); p.loop('alert', S.n(1.5, 3)); p.turnTo(p.sp.yaw); S.forage(p, S.n(5, 9)); } S.to(p); p.loop('eat', S.n(5, 10)).loop('washHands', S.n(3, 6)); if (S.odds(.4)) p.once('yawn'); else if (S.odds(.35)) p.fours('stretch'); S.out(p, S.one('walk', 'prowl', 'scurry')); } },
  { id: 'peekaboo', min: 1, max: 1, need: 'climb', play(S) { const p = S.in('bin'), k = 2 + Math.floor(S.r() * 3); for (let i = 0; i < k; i++) { p.hid(S.n(3, 11)).be('bin').loop('peek', S.n(3, 8)); if (i < k - 1) p.be('hid'); } S.to(p, 'stand', 'walk'); p.loop('scratchEar', S.n(2, 4)); if (S.odds(.6)) p.once('shrug'); if (S.odds(.4)) { S.hideIn(p); p.hid(1); p.done = true; } else S.out(p, S.one('walk', 'prowl')); } },
  { id: 'lookout', min: 2, max: 3, need: 'food', play(S) {
    const [w, a, b] = S.troop(); w.loop('look', S.n(3, 5)); a.until(w.t); S.forage(a, S.n(10, 18)); if (b) S.forage(b, S.n(8, 16)); while (w.t < a.t - 6) w.loop(S.one('look', 'alert', 'look', 'scratchEar'), S.n(3, 6)); w.until(a.t - 1).loop('alert', 2); a.until(w.t); a.be('up').loop('alert', S.n(1.5, 2.5)); // false alarm: they change over
    S.to(a); S.forage(w, S.n(7, 13)); while (a.t < w.t - 4) a.loop(S.one('look', 'eat', 'look'), S.n(3, 6)); S.meet(w, a); S.away();
  } },
  { id: 'quarrel', min: 2, max: 3, need: 'food', play(S) {
    const [a, b, c] = S.troop(); S.forage(a, S.n(6, 11)); b.until(a.t - 3).loop('look', 2); S.to(a, 'stand', 'sneak'); a.loop('eat', S.n(2, 4)); const T = S.meet(a, b); a.face(b.x, b.z).loop('hiss', 3.2); b.until(T + .6); b.face(a.x, a.z).loop('hiss', S.n(3, 5)); a.loop('stand4', S.n(1, 2)).loop('hiss', 1.6);
    if (c) { c.until(T + 1.5).face(a.x, a.z).loop('look', 3).loop('laugh', S.n(2, 4)).once('shrug'); } S.meet(a, b); const [win, lose] = S.odds(.5) ? [a, b] : [b, a]; lose.be('up').once('shrug'); S.to(lose); lose.loop('scratchEar', 2.5); S.forage(win, S.n(4, 7)); win.be('up').be('loot'); S.out(win); lose.until(win.t - 14).loop('look', 3); S.away();
  } },
  { id: 'washing up', min: 2, max: 4, need: 'food', play(S) { const L = S.troop(); L.forEach((p, i) => { p.until(3 + i * 1.7); if (i < 2) S.forage(p, S.n(5, 10)); S.to(p); p.loop('washHands', S.n(5, 10)); }); const T = S.meet(...L); L.forEach((p, i) => { p.until(T + i * S.n(.4, .9)); if (S.odds(.5)) p.once('shake'); if (i % 2) p.loop('washHands', S.n(3, 6)).loop('eat', S.n(4, 8)); else p.loop('eat', S.n(6, 11)).loop('washHands', S.n(3, 5)); }); S.away(); } },
  { id: 'sharing', min: 2, max: 3, need: 'food', play(S) {
    const [a, ...R] = S.troop(); S.forage(a, S.n(7, 13)); for (const q of R) { q.until(a.t - S.n(2, 5)).face(a.x, a.z).loop('look', 2); } S.to(a); const T = S.meet(a, ...R); a.face(R[0].x, R[0].z).once('wave'); R[0].face(a.x, a.z).until(a.t + .6); a.once('throw'); R[0].until(a.t).loop('eat', S.n(5, 9)); a.loop('eat', S.n(5, 9));
    if (R[1]) R[1].until(T + 5).once('shrug').loop('scratchEar', 3).loop('eat', S.n(4, 7)); S.meet(a, R[0]); for (const p of [a, R[0]]) p.loop('sit', S.n(8, 16)); S.away();
  } },
  { id: 'sleeper', min: 1, max: 3, need: '', play(S) {
    const p = S.in(); S.to(p, 'sleep'); p.loop('scratchEar', S.n(2, 4)).loop('sit', S.n(3, 6)).loop('sleep', S.n(38, 70)); if (S.count > 1) {
      for (let i = 1; i < S.count; i++) { const q = S.in(null, S.n(8, 16) + i * 4); S.to(q, 'stand', 'sneak'); q.face(p.x, p.z).loop('look', S.n(2, 4)); if (i === 1) { q.loop('laugh', S.n(2, 3)); S.forage(q, S.n(6, 11)); S.to(q); q.until(p.t - 2).face(p.x, p.z).once('throw'); } else q.loop('eat', S.n(5, 9)); } p.be('sit').loop('sit', 1.6).be('up').loop('alert', 2).once('yawn'); if (S.P[1]) p.face(S.P[1].x, S.P[1].z); p.once('shrug');
    } else p.loop('sit', S.n(3, 6)).be('up').once('yawn').fours('stretch').be('up').loop('scratchEar', S.n(2, 3)); S.away();
  } },
  { id: 'theft', min: 2, max: 3, need: 'food', play(S) {
    const a = S.in(); S.forage(a, S.n(9, 15)); S.to(a); const T = a.t; a.loop('washHands', S.n(8, 11)); const b = S.in(null, 0); b.until(0); S.to(b, 'stand', 'sneak'); b.until(T - S.n(0, 1.5)); S.to(b, S.site.s.spots.digBag.length ? 'dig' : 'rim', 'sneak'); b.be('loot'); const G = b.t; S.out(b, 'carry', true);
    a.until(G - .4).loop('alert', S.n(1.4, 2.2)).loop('hiss', 1.6); const e = S.site.ring[1] || S.site.ring[0]; if (e) { S.keep(a, e); a.sp = null; a.go(round(S.nav, S.site, a.x, a.z, e.x, e.z), 'scurry').loop('hiss', 3.2); } a.once('shrug'); if (S.count > 2) { const c = S.in(null, 5); S.to(c); c.until(G).loop('laugh', S.n(3, 5)).loop('eat', S.n(4, 7)); } S.forage(a, S.n(4, 8)); S.away();
  } },
  { id: 'over the shoulder', min: 1, max: 3, need: 'food', play(S) {
    const L = S.troop(), a = L[0], k = 3 + Math.floor(S.r() * 3); for (let i = 0; i < k; i++) { S.forage(a, S.n(3, 6), 'walk'); a.be('up'); const f = a.last.w0 + a.last.dw; a.turnTo(f + S.one(1.5, -1.5, 1.9, -1.9)).once('throw'); if (S.odds(.3)) a.once('shrug'); } a.loop('alert', 1.6); for (const q of L.slice(1)) { q.until(S.n(9, 13)).face(a.x, a.z).loop('look', 3).loop(S.one('laugh', 'alert'), 3); S.to(q); q.loop('eat', S.n(4, 9)).until(a.t - 3).once('shrug'); } S.away();
  } },
  { id: 'nobody looking', min: 1, max: 4, need: '', play(S) {
    const L = S.troop(), a = L[0]; a.loop('look', S.n(4, 5.6)).loop('dance', S.n(6, 10)).loop('alert', S.n(2, 3.4)).loop('look', 3).loop('dance', S.n(8, 14)); const T = a.t; L.slice(1).forEach((q, i) => { q.until(12 + i).face(a.x, a.z).loop('look', S.n(3, 5)).loop('laugh', S.n(2, 4)).until(T - S.n(4, 7)).loop('dance', S.n(9, 14)); }); const E = S.meet(...L);
    for (const p of L) p.until(E).loop('alert', S.n(2, 3)); a.loop('stand', S.n(1, 2)); if (S.odds(.5)) a.loop('dance', S.n(4, 7)); S.away();
  } },
  { id: 'own tail', min: 1, max: 3, need: '', play(S) { const L = S.troop(), a = L[0]; a.loop('look', 3).loop('stand4', S.n(1.5, 3)).loop('chaseTail', S.n(4.5, 9)).loop('stand4', S.n(1.2, 2)).loop('chaseTail', S.n(3, 6)).be('up').loop('scratchEar', S.n(3, 4.5)).loop('sit', S.n(4, 8)); L.slice(1).forEach((q, i) => q.until(8 + i * .8).face(a.x, a.z).loop('look', S.n(3, 5)).loop('laugh', S.n(5, 8)).once('shrug').until(a.t - 5)); if (S.odds(.4)) a.loop('chaseTail', 3).loop('stand4', 1); S.away(); } },
  { id: 'the gang', min: 4, max: 6, need: 'food', play(S) {
    const L = S.troop(S.count, 1), w = L[0]; w.loop('look', 4); L.slice(1).forEach((p, i) => { p.until(5 + i * .7); if (i < 3) S.forage(p, S.n(11, 19)); else p.loop('eat', S.n(5, 9)).loop('washHands', S.n(3, 6)); S.to(p); p.loop(S.one('eat', 'laugh', 'washHands'), S.n(3, 7)); }); const T = Math.max(...L.slice(1).map((p) => p.t)) + 1; while (w.t < T - 6) w.loop(S.one('look', 'alert', 'look'), S.n(3, 6));
    w.until(T).loop('alert', 1.8); for (const p of L.slice(1)) p.until(T + S.n(.3, .9)).loop('alert', S.n(.8, 1.5)); S.away(true);
  } },
  { id: 'false alarm', min: 2, max: 5, need: '', play(S) { const L = S.troop(); for (const p of L) p.loop(S.one('eat', 'washHands', 'eat'), S.n(6, 9)); const T = S.meet(...L); L.forEach((p, i) => { p.until(T + i * .25).loop('alert', S.n(4.5, 6)); }); const E = S.meet(...L); L[0].until(E + .5).once('shrug'); L.forEach((p, i) => { if (i) p.until(E + S.n(1, 2)); p.loop('laugh', S.n(3, 5)).loop('eat', S.n(5, 11)); if (S.odds(.3)) p.loop('sit', S.n(5, 9)); }); S.away(); } },
  { id: 'man inside', min: 2, max: 5, need: 'climb', play(S) {
    const i = S.in('bin'), L = []; i.hid(S.n(5, 8)).be('bin'); for (let k = 1; k < S.count; k++) { const p = S.in(null, k * S.n(1.2, 2.2)); S.to(p); p.loop('look', S.n(2, 4)); L.push(p); }
    for (const p of L) { i.until(p.t).loop('peek', S.n(3, 4)).be('hid').hid(S.n(3, 6)).be('bin'); p.until(i.t).face(i.x, i.z).once('wave'); S.to(p); p.loop('eat', S.n(6, 11)).loop(S.one('washHands', 'laugh', 'sit'), S.n(4, 7)); } i.loop('peek', S.n(3, 6)); for (const p of L) p.until(i.t - 2); S.away();
  } },
  { id: 'the apprentice', min: 2, max: 2, need: 'food', play(S) {
    const [a, b] = S.troop(); b.face(a.x, a.z); S.forage(a, S.n(6, 9)); b.until(a.t - 5).face(a.x, a.z).loop('look', 4); S.to(a); a.face(b.x, b.z).once('wave'); S.meet(a, b); S.forage(b, S.n(2.5, 4)); b.be('up').once('shrug'); a.until(b.t - 3).face(b.x, b.z).loop('laugh', S.n(2.5, 4)); S.meet(a, b); S.forage(b, S.n(6, 10)); a.until(b.t); b.be('up'); S.to(b); b.loop('eat', S.n(4, 7)).loop('dance', S.n(4, 6)); a.face(b.x, b.z).loop('laugh', S.n(3, 5)).loop('eat', S.n(3, 6)); S.away();
  } },
  { id: 'the queue', min: 3, max: 6, need: 'food', play(S) { const L = S.troop(S.count, 1.2); let T = Math.max(...L.map((p) => p.t)); for (const p of L) { p.until(T); S.forage(p, S.n(4, 7)); p.be('up'); T = p.t - .6; S.to(p, 'stand', S.one('walk', 'sneak')); p.loop('eat', S.n(4, 7)); if (S.odds(.5)) p.once('wave'); else p.loop('washHands', S.n(3, 5)); if (S.odds(.45)) S.out(p, 'prowl'); } S.away(); } },
  { id: 'floor show', min: 3, max: 6, need: '', play(S) { const L = S.troop(), a = L[0], R = L.slice(1); for (const q of R) { q.face(a.x, a.z).loop('sit', S.n(2, 4)); } S.meet(...L); a.loop('scratchEar', 2).once('wave').loop('dance', S.n(9, 14)).loop('chaseTail', 3).loop('dance', S.n(5, 8)).once('wave'); for (const q of R) { q.until(a.t + S.n(-1, .5)); if (S.odds(.6)) q.loop('laugh', S.n(2.5, 4)); else q.once('shrug'); } S.away(); } },
  { id: 'hide and seek', min: 2, max: 3, need: 'climb', play(S) {
    const h = S.in('bin'), L = []; h.hid(4).be('bin').loop('peek', S.n(2.5, 4)).be('hid'); for (let i = 1; i < S.count; i++) { const p = S.in(null, 3 + i * 1.5); S.to(p, 'stand', 'prowl'); p.loop('look', S.n(3, 5)); S.to(p, 'stand', 'sneak'); p.loop('stand4', S.n(3, 5)).loop('scratchEar', S.n(2.5, 4)).once('shrug'); L.push(p); }
    const T = S.meet(...L); h.hid(Math.max(.3, T - h.t + .5)).be('bin').loop('peek', S.n(2, 3)); for (const p of L) p.until(T + 1.2).face(h.x, h.z).loop('alert', 1.2).loop('laugh', S.n(3, 5)); S.to(h, 'stand', 'walk'); h.loop('laugh', S.n(2.5, 4)); S.away();
  } },
  { id: 'not worth it', min: 1, max: 2, need: 'food', play(S) { const p = S.in(); S.to(p); p.loop('stand4', S.n(3, 5)); S.forage(p, S.n(3, 5)); p.be('up').loop('scratchEar', 2.4).once('shrug'); S.forage(p, S.n(2.5, 4)); p.be('up').loop('hiss', S.n(1.6, 3.2)).once('shrug'); if (S.count > 1) { const q = S.in(null, 6); S.to(q); q.face(p.x, p.z).loop('look', 4).until(p.t).loop('laugh', S.n(2, 4)); S.forage(q, S.n(6, 11)); q.be('up').be('loot'); S.out(q); p.until(q.t - 16).loop('alert', 2); } S.out(p, S.one('walk', 'sneak')); } },
  { id: 'one bag each', min: 2, max: 4, need: 'food', play(S) { const L = S.troop(); let T = 0; for (const p of L) { p.until(T); S.forage(p, S.n(4, 8)); p.be('up').loop('look', S.n(1, 2.5)); p.be('loot'); T = p.t; S.out(p, 'carry', S.odds(.5)); } } },
  { id: 'one yawns, all yawn', min: 2, max: 5, need: '', play(S) { // it goes round, and comes back to where it began
    const L = S.troop(S.count, 1.1); for (const p of L) p.loop(S.one('look', 'scratchEar', 'stand'), S.n(2, 5)); let T = S.meet(...L); L.forEach((p) => { p.until(T).once('yawn'); T += S.n(.9, 1.5); }); const E = S.meet(...L); L.forEach((p, i) => { p.until(E + i * S.n(.2, .5)); if (i % 2) p.fours('stretch').loop('stand4', S.n(1, 2)).be('up'); else p.loop('scratchEar', S.n(2.4, 4)); });
    L[0].until(S.meet(...L)).once('yawn'); L.slice(1).forEach((p) => { p.until(L[0].t - S.n(.3, 1)).face(L[0].x, L[0].z).loop('laugh', S.n(2, 4)); if (S.odds(.35)) p.loop('sit', S.n(5, 9)); }); S.away();
  } },
  { id: 'bath day', min: 1, max: 3, need: 'climb', play(S) { // out of the bin, shaken, and in again; whoever stands beside him gets the rest
    const a = S.in('bin'), L = []; a.hid(S.n(3, 6)).be('bin').loop('peek', S.n(3, 5)); for (let i = 1; i < S.count; i++) { const q = S.in(null, i * 2); S.to(q); q.loop('look', S.n(2, 4)); L.push(q); } S.to(a, 'stand', 'walk'); a.once('shake').loop('washHands', S.n(3, 5)).once('shake');
    for (const q of L) { q.until(a.t - S.n(.8, 1.2)).face(a.x, a.z).loop('alert', 1.4).once('shake'); if (S.odds(.5)) q.loop('hiss', 1.6); else q.once('shrug'); q.loop('eat', S.n(4, 8)); } if (S.odds(.6) && S.hideIn(a)) { a.hid(S.n(4, 7)).be('bin').loop('peek', S.n(3, 6)); } else a.fours('stretch').be('up').loop('scratchEar', 3); S.away();
  } },
  { id: 'early shift', min: 1, max: 2, need: 'climb', play(S) { const p = S.in(); S.to(p); p.wait(S.n(2, 4)); if (S.count > 1) { const q = S.in(null, 5); S.to(q); q.until(p.t).face(p.x, p.z).loop('look', S.n(3, 5)).once('wave').until(p.t + S.n(12, 18)).loop('sit', S.n(5, 9)); } S.hideIn(p); p.hid(S.n(4, 8)).be('bin').loop('peek', S.n(4, 9)).be('hid').hid(S.n(3, 6)).be('bin').loop('peek', 3); S.away(); } },
];

// ═════════════════════════════════════════════ ONE GOES FOR A WALK ═════════════════════════════════════════════
const STROLLS = {
  window(p, W) { p.loop('look', W.n(3, 5.6)).loop('scratchEar', W.n(1.5, 3)); if (W.r() < .4) p.once('shrug'); },
  nosy(p, W) { p.loop('stand4', W.n(3, 7)); if (W.r() < .35) p.fours('stretch'); if (W.r() < .5) p.be('up').loop('look', W.n(3, 5)); },
  dandy(p, W) { p.turnTo(p.yaw + PI * .8).once('wave').loop('stand', W.n(1.5, 3)); if (W.r() < .5) p.loop('washHands', W.n(2.6, 5)); else p.once('shake'); },
  nervous(p, W) { p.be('up').loop('alert', W.n(2, 4)).loop('look', W.n(2, 4)); },
  sleepy(p, W) { p.turnTo(p.yaw + PI).once('yawn').loop('scratchEar', 2.4).loop('sit', W.n(7, 14)); if (W.r() < .4) p.loop('sleep', W.n(14, 26)).loop('sit', 3).be('up').fours('stretch'); },
  dancer(p, W) { p.loop('look', W.n(2, 4)).turnTo(p.yaw + PI * .9).loop('dance', W.n(5, 10)).loop('alert', W.n(1.5, 2.5)); },
  lost(p, W) { p.loop('look', 5.6).once('shrug').turnTo(p.yaw + PI * .7).loop('look', W.n(3, 5)).loop('scratchEar', W.n(2, 3)); },
  courier(p) { p.turnTo(p.yaw + .02); },
  hungry(p, W) { p.loop('eat', W.n(4, 9)).loop('washHands', W.n(3, 5)); },
};
const MOODS = Object.keys(STROLLS), STEP = { nosy: 'prowl', nervous: 'scurry', courier: 'carry' };

/** Through one block or two, from corner to corner, keeping to the shop fronts and crossing only with the light. */
function stroll(nav, seed, T0, half, moodAt) {
  const r = rng(seed), W = { r, n: (a, b) => a + r() * (b - a) }, mood = MOODS[moodAt % MOODS.length], N = nav.nooks.filter((n) => n.block >= half * 3 && n.block < half * 3 + 3); if (!N.length) return null;
  const G = STEP[mood] || 'walk', at = N[Math.floor(r() * N.length)], p = new Pen('rc', { x: at.x, z: at.z, yaw: at.side * -PI / 2, pose: GAIT.rc[G].pose }, r, W.n(.92, 1.1), W.n(.96, 1.04)); p.tr.t0 = 0;
  const walk = (x, z, how = G) => {
    const L = nav.path(p.x, p.z, x, z); if (!L) return false; if (how !== 'scurry') { p.go(L.slice(1), how); return true; }
    let rest = L; for (;;) { const len = new Way(rest).len, d = W.n(5, 9); if (len < d + 2) break; const [a, b] = cut(rest, len - d); p.go(a.slice(1), 'scurry').loop('stand4', W.n(.8, 1.8)); rest = b; } p.go(rest.slice(1), 'scurry'); return true;
  };
  /** Waits for the light, then hurries over on all fours. */
  const cross = (a, b, ave) => {
    if (!walk(a[0], a[1])) return false; p.be('up').face(b[0], b[1]); const need = dist(a[0], a[1], b[0], b[1]) / (GAIT.rc.scurry.v * p.k) + .8, lo = ave ? WALK[0] + 1.2 : AVE_GO[0] + 1.2, hi = (ave ? WALK[1] : AVE_GO[1]) - need, c = mod(T0 + p.t + 1.8, CYCLE); let w = c >= lo && c <= hi ? 1 : 1 + mod(lo + r() - c, CYCLE);
    p.wait(w); p.last.hold = true; p.be('four').go([b], 'scurry'); p.last.cross = true; if (G !== 'prowl' && G !== 'scurry') p.be('up'); return true;
  };
  let side = at.side, b = at.block, dir = at.sd, legs = mood === 'courier' ? 1 : 1 + (r() < .65 ? 1 : 0) + (r() < .2 ? 1 : 0);
  for (let leg = 0; leg < legs; leg++) {
    const A = STREETS[b], B = STREETS[b + 1]; if (!A || !B) break; const z0 = dir > 0 ? A.z + A.half + 4 : B.z - B.half - 4, z1 = dir > 0 ? B.z - B.half - 4 : A.z + A.half + 4, k = 2 + Math.floor(r() * 2);
    for (let i = 0; i < k; i++) { // stops at the shop windows, nose to the glass
      const z = lerp(z0, z1, (i + W.n(.25, .8)) / k), wall = side < 0 ? westLine(z) : eastLine(z), x = wall - side * W.n(.55, .8); if (!nav.clear(x, z, .24)) continue; if (!walk(x, z)) return leg || i ? p : null; if (mood !== 'courier') { if (G !== 'prowl') p.be('up'); p.turnTo(side * PI / 2); } STROLLS[mood](p, W);
    }
    if (leg === legs - 1) break; const e = b + (dir > 0 ? 1 : 0), S = STREETS[e], over = b + dir >= 0 && b + dir < STREETS.length - 1 && S.n !== 42 && r() < .6; // on over the side street, or over the avenue
    if (over) { const X = footCrossings(S).filter((x) => Math.sign(x) === side); if (!X.length) break; const x = X[Math.floor(r() * X.length)] + W.n(-1.2, 1.2), q = S.road + .8; if (!cross([x, S.z - dir * q], [x, S.z + dir * q], false)) break; b += dir; }
    else { const z = crossZ(S)[dir > 0 ? 0 : 1] + W.n(1.2, 1.6) * (r() < .5 ? -1 : 1), L = AVE.x0 - 1.4, Rr = AVE.x1 + 1.4; if (!nav.clear(L, z, .3) || !nav.clear(Rr, z, .3) || !cross(side < 0 ? [L, z] : [Rr, z], side < 0 ? [Rr, z] : [L, z], true)) break; side = -side; dir = -dir; }
  }
  const E = nav.nooks.filter((n) => n.side === side && n.block === b && n !== at).sort((m, n) => Math.abs(m.z - p.z) - Math.abs(n.z - p.z)); for (const n of [...E, ...nav.nooks.filter((q) => q.side === side && q.block === b)]) if (walk(n.x, n.z)) { p.loop(p.pose === 'four' ? 'stand4' : p.pose === 'loot' ? 'eat' : 'look', 1); return p; } return null;
}

// ═════════════════════════════════════════════ THE REAPER ═════════════════════════════════════════════
/** The words of his stage directions. st: where he performs, chosen clear by a metre all round. */
class Solo {
  constructor(nav, p, st, r, T0, from) { this.nav = nav; this.p = p; this.st = st; this.r = r; this.T0 = T0; this.from = from; }
  n(a, b) { return a + this.r() * (b - a); }
  odds(k) { return this.r() < k; }
  street(off = 0) { this.p.face(this.st.lx, this.st.lz); if (off) this.p.turnTo(this.p.yaw + off); return this.p; }
  /** Nothing built within r metres of where he stands (or of another place). */
  clear(r, x = this.p.x, z = this.p.z) { const c = this.nav.col; return c.clear ? c.clear(x, z, r) : this.nav.clear(x, z, Math.min(r, 1)); }
  /** n rounds of a loop that should end where it began. */
  rounds(clip, n = 1) { const c = this.p.C[clip]; return c ? this.p.loop(clip, n * c.dur / this.p.k) : this.p.loop('stand', 3); }
  /** How hard the wind blows here at this moment of the shared clock. */
  wind() { return gust(this.p.x, this.p.z, mod(this.T0 + this.p.t, DAY)); }
  walk(x, z, how = 'walk') { const L = this.nav.path(this.p.x, this.p.z, x, z, 1); if (!L) return false; if (how === 'march' && !(this.clear(1.45) && this.clear(1.45, x, z))) how = 'walk'; this.p.go(L.slice(1), how); return true; } // on the shoulder the blade reaches 1.4 m behind him
  enter(how = 'walk') { return this.walk(this.st.x, this.st.z, how); }
  /** Another free place on the same block, or null. */
  other() { const L = this.nav.stages.filter((s) => s !== this.st && s.side === this.st.side && s.block === this.st.block); return L.length ? L[Math.floor(this.r() * L.length)] : null; }
  high(clip) { return this.st.wall > 3.2 && this.clear(1) ? clip : 'adjustMask'; } // the scythe goes up to 2.5 m: not under an awning
  wide(clip) { return this.st.wall > 3.2 && dist(this.p.x, this.p.z, this.st.x, this.st.z) < .5 && this.clear(clip === 'sweep' ? 2.15 : 1.3) ? clip : 'bow'; }
  leave(how = 'walk') { const p = this.p, N = this.nav.nooks.filter((n) => n.big && n.side === Math.sign(p.x)).sort((a, b) => dist(a.x, a.z, p.x, p.z) + (a === this.from ? 25 : 0) - dist(b.x, b.z, p.x, p.z) - (b === this.from ? 25 : 0)); for (const n of N.slice(0, 4)) if (this.walk(n.x, n.z, how)) { p.be('up').loop('stand', 1); return true; } return false; }
}
const RITES = [
  { id: 'through the crowd', play(S) { S.enter(); S.street(S.n(-.5, .5)).loop('stand', S.n(3, 6)).loop('turnHead', 8); const o = S.other(); if (o && S.walk(o.x, o.z)) { S.p.face(o.lx, o.lz).loop('freeze', S.n(4, 8)); } S.leave(); } },
  { id: 'across the street', play(S) { S.enter(); S.street().loop('freeze', S.n(6, 10)).loop('turnHead', 8); if (S.wind() > .55) S.p.once('adjustMask'); S.p.loop('freeze', S.n(6, 10)).loop('turnHead', 8).loop('freeze', S.n(6, 12)); S.p.turnTo(S.p.yaw + S.n(-.7, .7)).loop('turnHead', 8).loop('stand', S.n(2, 4)); if (S.odds(.5)) S.p.once('bow'); S.leave(); } },
  { id: 'you', play(S) { S.enter(); S.street(S.n(-.6, .6)).loop('freeze', S.n(4, 7)).once('point').loop('freeze', S.n(2, 5)); S.p.turnTo(S.p.yaw + S.n(.7, 1.1) * (S.odds(.5) ? 1 : -1)).once('point').loop('beckon', S.n(3.4, 6.8)).loop('stand', S.n(2, 4)).once('adjustMask'); S.leave(); } },
  { id: 'after someone', play(S) { S.enter(); S.street().loop('turnHead', 8).once('point'); const o = S.other(); if (o) { S.walk(o.x, o.z, 'march'); S.p.be('up').face(o.lx, o.lz); } S.p.loop('stand', S.n(2, 4)).once('checkWatch').once('adjustMask').loop('stand', S.n(2, 4)); S.leave(); } },
  { id: 'an appointment', play(S) { S.enter(); S.street().once('checkWatch').loop('tapStaff', 5.6).loop('turnHead', 8).once('checkWatch').loop('tapStaff', 2.8 * (1 + Math.floor(S.r() * 3))); S.leave('march'); } },
  { id: 'pictures', play(S) { S.enter(); S.street().loop('wave', S.n(2.4, 4.8)).loop('pose', S.n(6, 10)).loop('stand', S.n(1.5, 3)); S.p.turnTo(S.p.yaw + S.n(-.7, .7)).loop('pose', S.n(6, 12)).loop('wave', 2.4).once('bow'); S.leave(); } },
  { id: 'at the crossing', play(S) {
    const s = STREETS[S.st.block + (S.odds(.5) ? 1 : 0)], side = S.st.side, z = crossZ(s)[s === STREETS[S.st.block] ? 1 : 0] + 1.5 * (S.odds(.5) ? 1 : -1), W = AVE.x0 - 2.5, E = AVE.x1 + 2.5, a = side < 0 ? W : E, b = side < 0 ? E : W;
    if (!S.nav.clear(W, z, .9) || !S.nav.clear(E, z, .9) || !S.nav.clear(W + 1.3, z, .6) || !S.nav.clear(E - 1.3, z, .6) || !S.walk(a, z)) { S.enter(); S.street().once('checkWatch').loop('turnHead', 8); return S.leave(); }
    const p = S.p; p.face(b, z).loop('stand', S.n(2, 4)).once('checkWatch'); const c = mod(S.T0 + p.t + 1.5 + 1.7 / p.k, CYCLE), hi = WALK[1] - Math.abs(b - a) / (GAIT.rp.march.v * p.k) - .8; p.wait(1.5 + (c >= WALK[0] + 1 && c <= hi ? 0 : mod(WALK[0] + 1 + S.r() * .8 - c, CYCLE)));
    p.last.hold = true; p.be('sho').go([[b, z]], 'march'); p.last.cross = true; p.be('up').loop('turnHead', 8); S.leave();
  } },
  { id: 'the dancer', play(S) { S.enter(); S.street().loop('stand', S.n(2, 4)).loop('dance', S.n(5, 9)).loop('freeze', S.n(3, 5)).loop('dance', S.n(7, 12)).once(S.high('scratch')); if (S.odds(.6)) S.p.loop('dance', S.n(4, 7)); S.p.once('bow'); S.leave(); } },
  { id: 'a cold', play(S) { S.enter(); S.street(S.n(-.4, .4)).loop('freeze', S.n(4, 7)).loop('shiver', S.n(3, 5)).once('sneeze').once('adjustMask').loop('stand', S.n(3, 6)).once('sneeze').loop('shiver', S.n(2.2, 5)); S.leave('march'); } },
  { id: 'boo', play(S) { S.enter(); S.street().loop('freeze', S.n(9, 15)).loop('loom', S.n(4, 6)).once('startle').loop('laugh', S.n(3, 6)).loop('wave', S.n(2.4, 4.8)); if (S.odds(.5)) S.p.turnTo(S.p.yaw + S.n(-1, 1)).loop('freeze', S.n(6, 10)).once('startle'); S.leave(); } },
  { id: 'practice', play(S) { S.enter(); S.street(S.n(-.3, .3)).loop('turnHead', 8).once(S.wide('sweep')).loop('stand', S.n(2, 4)).once(S.wide('spin')).loop('pose', S.n(5, 7)).once(S.high('scratch')).once('bow'); S.leave(); } },
  { id: 'tired feet', play(S) { // both fists on the staff, chin on both fists; the city goes on without him
    S.enter(); S.street(S.n(-.5, .5)).loop('stand', S.n(2, 4)).loop('turnHead', 8).loop('leanStaff', S.n(6, 11)); S.rounds('doze', 1 + (S.odds(.45) ? 1 : 0)).loop('turnHead', 8).once('adjustMask').loop('leanStaff', S.n(5, 9)); if (S.odds(.5)) S.rounds('doze').once('startle'); else S.p.once('checkWatch'); S.p.once('nod'); S.leave();
  } },
  { id: 'good evening', play(S) { // a small nod to the left, a small nod to the right
    S.enter(); S.street(S.n(.3, .8)).loop('stand', S.n(2, 3)).once('nod').loop('turnHead', 8); S.p.turnTo(S.p.yaw - S.n(.7, 1.3)).once('nod').loop(S.wind() > .5 ? 'shiver' : 'leanStaff', S.n(4, 7)); const o = S.other(); if (o && S.walk(o.x, o.z)) S.p.face(o.lx, o.lz).once('nod').loop('stand', S.n(2, 4)).once(S.odds(.5) ? 'bow' : 'nod').loop('leanStaff', S.n(5, 8)); S.leave();
  } },
  { id: 'wrong address', play(S) { S.enter(); S.street(S.n(-.9, .9)).loop('turnHead', 8).once(S.high('scratch')); const o = S.other(); if (o && S.walk(o.x, o.z)) S.p.face(o.lx, o.lz); S.p.once('checkWatch').loop('turnHead', 8).once('adjustMask'); if (S.walk(S.st.x, S.st.z)) S.street().loop('laugh', S.n(2.8, 5)); S.leave(); } },
];

/** One of his appearances, or null when he finds no way in. */
function haunt(nav, e) {
  const r = rng(e.seed), S = nav.stages, st = S[e.st], N = nav.nooks.filter((n) => n.big && n.side === st.side).sort((a, b) => dist(a.x, a.z, st.x, st.z) - dist(b.x, b.z, st.x, st.z)).slice(0, 3);
  const from = N.length > 1 && r() < .5 ? [N[1], N[0], N[2]] : N;
  for (const n of from) if (n && nav.path(n.x, n.z, st.x, st.z, 1)) { const p = new Pen('rp', { x: n.x, z: n.z, yaw: -n.side * PI / 2 }, r, .95 + r() * .1); p.tr.t0 = 0; RITES[e.k].play(new Solo(nav, p, st, r, e.T0, n)); return p; } return null;
}

// ═════════════════════════════════════════════ WHO IS ABOUT ═════════════════════════════════════════════
const SITE_WINDOW = 240, WALK_WINDOW = 480, REAPER_WINDOW = 1200, CHAIN = 24; // seconds; all divide the day of the shared clock
const POOL = 30, _o = { x: 0, y: 0, z: 0, yaw: 0, clip: 'stand', phase: 0, clip2: null, phase2: 0, mix: 0 };
const headcount = (u) => (u < .46 ? 1 : u < .72 ? 2 : u < .87 ? 3 : u < .945 ? 4 : u < .98 ? 5 : 6);
const since = (t, t0) => { const d = t - t0; return d < -DAY / 2 ? d + DAY : d > DAY / 2 ? d - DAY : d; };

function actor(re) {
  const a = { person: re ? 'reaper:A' : 'raccoon:A', visitor: true, re, on: false, shown: false, x: undefined, y: 0, z: undefined, yaw: 0, clip: 'stand', phase: 0, clip2: null, phase2: 0, mix: 0, size: 1, tempo: 1, site: null, tr: null, t0: 0, local: 0, ov: null, ou: 0, kind: '', jump: -1, away: false, fl: null, tail: { clip: 'stand', phase: 0, x: 0, y: 0, z: 0, yaw: 0 }, tk: 9, side: 0, ox: 0, oz: 0, way: false, firm: false, long: 0, vg: null, vc: null, vp: 0, wg: null, wc: null, wp: 0, cool: 0, shy: 0, calm: 0, fright: -1, nerve: 1, stuck: 0, deaf: 0, eye: { x: 0, y: 1.6, z: 0 },
    at(t, o) { if (!a.shown) { o.hide = true; return; } o.x = a.x; o.y = a.y; o.z = a.z; o.yaw = a.yaw; o.clip = a.clip; o.phase = a.phase; o.clip2 = a.clip2; o.phase2 = a.phase2; o.mix = a.mix; o.s = a.size; o.pin = true; if (a.re && a.ov && a.kind === 'notice' && !/^turnHead/.test(a.clip)) { o.gaze = a.eye; o.gazeK = .7; } } }; // his way is his own: he steers round people himself
  return a;
}

const MAPS = new WeakMap(); // the walking map takes a moment to make and never changes: kept from one round to the next
export class Visitors {
  constructor({ ctx, seed = 1 }) {
    this.seed = Math.floor(seed) % 1000003; this.nav = MAPS.get(ctx.collide); if (!this.nav) MAPS.set(ctx.collide, this.nav = new Nav(ctx.collide)); this.list = []; for (let i = 0; i < POOL; i++) this.list.push(actor(false)); this.reaper = actor(true); this.list.push(this.reaper);
    this.sites = TRASH.slice().sort((a, b) => a.z - b.z || a.x - b.x).map((s, i) => ({ s, i, doors: null, ring: [], mids: [], nb: [], far: [], climb: s.climb, food: s.spots.rummage.length + s.spots.digBag.length > 0 }));
    for (const a of this.sites) for (const b of this.sites) if (a !== b) { const d = dist(a.s.x, a.s.z, b.s.x, b.s.z); if (d < 34) a.nb.push(b.i); if (d < 95) a.far.push(b.i); }
    this.me = { x: 0, z: 0, yaw: 0, v: 0, on: false }; this.pt = -1; this.chain = -1; this.dealt = []; this.built = new Set(); this.next = 0; this.quiet = 0; this.hit = { kind: '', person: '', x: 0, y: 0, z: 0, d: 0 }; this.day = this.reaperDay(); this.strollOff = Math.floor(rng(this.seed + 77)() * 9); this.mail = []; this.post = 0;
  }

  // ---------------------------------------------------------------- the shared plan
  /** Which bins have company in window w. Worked out a chain of windows at a time, so nothing comes back soon or close by. */
  deal(w) {
    const c = Math.floor(w / CHAIN); if (c !== this.chain) {
      this.chain = c; this.dealt = []; const seen = this.sites.map(() => []), last = this.sites.map(() => -9);
      for (let j = 0; j < CHAIN; j++) {
        const r = rng(this.seed * 131 + (c * CHAIN + j) * 977 + 5), roll = this.sites.map(() => r()), order = this.sites.map((s) => s.i).sort((a, b) => roll[a] - roll[b]), L = [];
        for (const i of order) {
          const s = this.sites[i]; if (roll[i] > (s.s.big ? .42 : .25) || j - last[i] < 2 || L.some((e) => s.nb.includes(e.i))) continue;
          const n = headcount(r()), fits = SCRIPTS.map((q, k) => k).filter((k) => { const q = SCRIPTS[k]; return n >= q.min && n <= q.max && (!q.need || s[q.need]); }); const near = new Set(seen[i].slice(-5)); for (const k of s.far) for (const v of seen[k].slice(-2)) near.add(v);
          const fresh = fits.filter((k) => !near.has(k)), from = fresh.length ? fresh : fits; if (!from.length) continue; const k = from[Math.floor(r() * from.length)]; L.push({ i, n, k, seed: Math.floor(r() * 1e9), at: 4 + r() * 46 }); seen[i].push(k); last[i] = j;
        }
        this.dealt.push(L);
      }
    } return this.dealt[w - c * CHAIN];
  }
  /** His whole day at once: a new outfit, act and place each time. */
  reaperDay() {
    const out = [], S = this.nav.stages, r = rng(this.seed * 7 + 40031), decks = {}; let last = null, coat = -1, act = -1; if (!S.length) return out;
    const draw = (name, n, not = -1) => { let D = decks[name]; if (!D || !D.length) { D = decks[name] = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [D[i], D[j]] = [D[j], D[i]]; } if (n > 1 && D[n - 1] === not) [D[0], D[n - 1]] = [D[n - 1], D[0]]; } return D.pop(); };
    for (let w = 0; w < DAY / REAPER_WINDOW; w++) {
      const yes = r() < .5, u = r(), seed = Math.floor(r() * 1e9); if (!yes) { out.push(null); continue; } let st = 0; for (let i = 0; i < 12; i++) { st = Math.floor(r() * S.length); if (!last || S[st].block !== last.block || S[st].side !== last.side) break; } last = S[st]; coat = draw('coat', 4, coat); act = draw('act', RITES.length, act);
      out.push({ st, coat, k: act, seed, T0: w * REAPER_WINDOW + 5 + u * (REAPER_WINDOW - 480) });
    } return out;
  }
  free() { for (let i = 0; i < POOL; i++) if (!this.list[i].on) return this.list[i]; return null; }
  cast(a, p, t0, t, person, site) {
    a.person = person; a.on = true; a.shown = false; a.x = undefined; a.tr = p.tr; a.t0 = t0; a.local = since(t, t0); a.ov = null; a.away = false; a.jump = -1; a.tk = 9; a.side = a.ox = a.oz = 0; a.vg = a.wg = null; a.cool = 0; a.shy = 0; a.calm = 0; a.fright = -1; a.stuck = 0; a.deaf = 0; a.site = site; a.size = p.size; a.tempo = p.k; a.nerve = .8 + Math.random() * .45;
  }
  /** Prepares at most one scene per call, only those a player could come across. */
  direct(t) {
    const me = this.me, w = Math.floor(t / SITE_WINDOW);
    for (const e of this.deal(w)) {
      const key = w * 64 + e.i, s = this.sites[e.i]; if (this.built.has(key) || dist(me.x, me.z, s.s.x, s.s.z) > 120) continue; this.built.add(key); if (!s.doors) openSite(this.nav, s); if (!s.doors.length && (e.n > 1 || SCRIPTS[e.k].id !== 'peekaboo')) return;
      const S = new Scene(this.nav, s, e.seed, e.n); SCRIPTS[e.k].play(S); for (const p of S.P) if (!p.done) S.out(p);
      const t0 = w * SITE_WINDOW + e.at; S.P.forEach((p, i) => { if (since(t, t0) > p.tr.T) return; const a = this.free(); if (a) this.cast(a, p, t0, t, 'raccoon:' + LETTERS[(S.off + i) % 4], s); }); return;
    }
    for (let half = 0; half < 2; half++) { // north and south of 45th Street, by turns
      const v = Math.floor(mod(t - half * SITE_WINDOW, DAY) / WALK_WINDOW), key = -10 - v * 2 - half; if (this.built.has(key)) continue; this.built.add(key); const seed = this.seed * 53 + v * 1931 + half * 71, r = rng(seed); if (r() > .5) continue;
      const t0 = mod(v * WALK_WINDOW + half * SITE_WINDOW + 5 + r() * 90, DAY), p = stroll(this.nav, seed + 1, t0, half, this.strollOff + v * 4 + half * 2), a = p && since(t, t0) < p.tr.T && this.free(); if (a) this.cast(a, p, t0, t, 'raccoon:' + LETTERS[Math.floor(r() * 4)], null); return;
    }
    const v = Math.floor(t / REAPER_WINDOW), key = -5000 - v, e = this.day[v]; if (e && !this.built.has(key) && !this.reaper.on) { this.built.add(key); const p = haunt(this.nav, e); if (p && since(t, e.T0) < p.tr.T) this.cast(this.reaper, p, e.T0, t, 'reaper:' + LETTERS[e.coat], null); }
    if (this.built.size > 240) { const keep = [...this.built].slice(-90); this.built.clear(); for (const k of keep) this.built.add(k); }
  }

  // ---------------------------------------------------------------- what this player sees
  /** Could the player notice someone appear at this point? */
  seen(a, x, z) {
    const m = this.me; if (!m.on) return false; const dx = x - m.x, dz = z - m.z, d = Math.hypot(dx, dz); if (d < 2) return true; if (d > (a.re ? 90 : 48)) return false; if (d > 4 && (-Math.sin(m.yaw) * dx - Math.cos(m.yaw) * dz) / d < .42) return false;
    if (a.site && a.site.s.rim >= .9) { const s = a.site.s, S = Math.sin(s.yaw), C = Math.cos(s.yaw), front = (m.x - s.x) * S + (m.z - s.z) * C, his = (x - s.x) * S + (z - s.z) * C, mx = (m.x - s.x) * C - (m.z - s.z) * S, hx = (x - s.x) * C - (z - s.z) * S; if (his < -.25 && front > 1.2 && Math.abs(hx) < s.r * .65 && Math.abs(mx) < front * .5) return false; } // the bin is in the way
    return !walled(m.x, m.z, x, z);
  }
  pen(a, g, r = Math.random) { return new Pen(a.re ? 'rp' : 'rc', { x: a.x, y: a.y, z: a.z, yaw: a.yaw, pose: g.pose, clip: a.clip, phase: a.phase, foot: g.foot, rs: g.rs, binY: g.binY }, r, a.tempo, a.size); }
  play(a, p, kind) { a.ox = a.oz = 0; a.ov = p.tr; a.ou = 0; a.kind = kind; a.jump = -1; a.tk = 9; }
  /** Stops and stares, then goes on with what he was doing. */
  stare(a, g) {
    const me = this.me, R = Math.random, p = this.pen(a, g), y = a.yaw, d = dist(a.x, a.z, me.x, me.z), to = wrap(Math.atan2(me.x - a.x, me.z - a.z) - y);
    p.turnTo(y + clamp(to, -1.1, 1.1)); if (g.pose === 'four') p.loop(d < 3.4 ? 'hiss' : 'stand4', 1.6 + R() * 1.6); else { p.loop('alert', 1.2 + R() * 1.6); const u = R(); if (u < .3) p.loop('look', 1.5 + R() * 2); else if (u < .42) p.once('shrug'); else if (u < .5) p.once('wave'); } p.turnTo(y); this.play(a, p, 'stare'); a.cool = 9 + R() * 9;
  }
  duck(a, g, long) { const R = Math.random, p = this.pen(a, g); p.be('hid').hid(long ? 9 + R() * 10 : 1.6 + R() * 3).be('bin').loop('peek', 1.2); this.play(a, p, 'duck'); a.cool = 1 + R() * 3; }
  /** Everything dropped, away on all fours. */
  bolt(a, g) {
    const me = this.me, p = this.pen(a, g); if (a.site && !a.site.doors.length) { this.stare(a, g); return; } if (a.site) {
      const D = a.site.doors; let best = null, bs = -1e9; p.be('four'); for (const d of D) { const L = [...round(this.nav, a.site, p.x, p.z, d.pts[d.pts.length - 1][0], d.pts[d.pts.length - 1][1]), ...back(d.pts).slice(1)], w = new Way([[p.x, p.z], ...L]); let near = 9; for (let s = .6; s < 7; s += .8) { w.at(s, _a); near = Math.min(near, dist(_a.x, _a.z, me.x, me.z)); } const v = near * 2 + Math.random() * 1.5 + (d.kind === 'corner' ? 1 : 0); if (v > bs) { bs = v; best = L; } }
      a.fl = [[p.x, p.z], ...best]; p.go(best, 'scurry').loop('stand4', 1); this.play(a, p, 'flee'); a.shy = Math.max(a.shy, 8 + Math.random() * 8); a.calm = 0;
      for (const b of this.list) if (b !== a && b.on && b.shown && b.site === a.site && b.fright < 0 && b.kind !== 'flee') b.fright = .15 + Math.random() * .8; return; // one runs, all run
    }
    // On a stroll: ahead along his own way if that leads off, otherwise back a little and wait.
    const tr = a.tr, keep = tr.i, L = []; let x = a.x, z = a.z, run = 0, jump = -1, n = 0; for (let u = a.local + .4; u < tr.T && run < 9; u += .4) { const q = tr.at(u, _o); if (q.cross || q.hold) break; const d = dist(_o.x, _o.z, x, z); if (d > .3) { L.push([_o.x, _o.z]); run += d; x = _o.x; z = _o.z; } if (q.safe && u - q.t > q.fade + .1 && run > 3 && (q.pose === 'up' || q.pose === 'four')) { jump = u; n = L.length; } } tr.i = keep;
    const now = this.sh(a); L.length = Math.min(L.length, n); if (jump > 0 && L.length && dist(L[Math.min(L.length - 1, 5)][0], L[Math.min(L.length - 1, 5)][1], me.x, me.z) > dist(a.x, a.z, me.x, me.z)) {
      const q = tr.at(jump, _o); tr.i = keep; const e = [_o.x, _o.z], yaw = _o.yaw, M = L.filter((m, i) => i === 0 || dist(m[0], m[1], e[0], e[1]) > .5); p.go([...M, e], 'scurry').be(q.pose).turnTo(yaw); p.until(jump - now); this.play(a, p, 'dash'); a.jump = jump; a.cool = 12; return;
    }
    L.length = 0; x = a.x; z = a.z; run = 0; for (let u = a.local - .4; u > 0 && run < 7; u -= .4) { const q = tr.at(u, _o); if (q.cross || q.hold) break; const d = dist(_o.x, _o.z, x, z); if (d > .3) { L.push([_o.x, _o.z]); run += d; x = _o.x; z = _o.z; } } tr.i = keep; if (run < 1.5) { this.stare(a, g); return; }
    const y = a.yaw, home = [[a.x, a.z]]; p.go(L, 'scurry').be('up').face(me.x, me.z).loop('alert', 2 + Math.random() * 2).loop('look', 2 + Math.random() * 3); p.go([...back(L).slice(1), ...home], 'walk').be(g.pose).turnTo(y); this.play(a, p, 'back'); a.cool = 14;
  }
  /** Back from where he fled to, to the very thing he left. */
  comeBack(a) {
    const tr = a.tr, g = tr.at(a.local, _o), yaw = _o.yaw, L = back(a.fl), p = new Pen('rc', { x: L[0][0], z: L[0][1], yaw: Math.atan2(L[1][0] - L[0][0], L[1][1] - L[0][1]), pose: 'four' }, Math.random, a.tempo, a.size), [far, near] = cut(L, 1.4); p.rs = g.rs;
    p.loop('stand4', .8 + Math.random()).go(far.slice(1), 'walk').go(near.slice(1), 'sneak'); if (g.pose === 'rim') p.turnTo(g.rs.yaw); else p.turnTo(yaw); if (g.pose !== 'loot') p.be(g.pose); this.play(a, p, 'return'); a.away = false; a.shown = true;
  }
  /** The Reaper has noticed you. */
  notice(a, g) {
    const me = this.me, R = Math.random, d = dist(a.x, a.z, me.x, me.z), y = a.yaw, to = wrap(Math.atan2(me.x - a.x, me.z - a.z) - y), p = this.pen(a, g); if (Math.abs(to) > .35 && Math.abs(to) < 1.5 && R() < .7) p.add(to < 0 || !RP.turnHeadL ? 'turnHead' : 'turnHeadL', 8 / a.tempo, { safe: true, fade: .45 }); // well to one side: only the head goes round
    else { p.turnTo(y + to); const u = R(); if (d < 3.4 && u < .4) p.loop('loom', 3 + R() * 2); else if (u < .4) p.loop('freeze', 3 + R() * 4); else if (u < .55) p.once('nod').loop('stand', 1 + R()); else if (u < .76) p.once('point'); else p.loop('beckon', 3.4 + R() * 3.4); p.loop('stand', .8 + R()).turnTo(y); }
    this.play(a, p, 'notice'); a.cool = 28 + R() * 40;
  }
  /** Second to start the same thing beside another: something else, or out of step. Kept until the piece is over, and faded like any other. */
  vary(a, g, u) {
    const tr = a.ov || a.tr; if (a.vg !== g) {
      a.wg = a.vg; a.wc = a.vc; a.wp = a.vp; a.vg = g; a.vc = null; a.vp = 0;
      if (g.fade === 0 && a.wg && a.wg.clip === g.clip) { a.vc = a.wc; a.vp = a.wp; }
      else if (!g.way && !g.turn && !g.once && !g.fix && g.T > .9 && g.clip !== 'chaseTail') {
        const near = (c) => { for (const b of this.list) if (b !== a && !b.re && b.shown && b.x !== undefined && b.clip === c && dist(b.x, b.z, _o.x, _o.z) < 3.4) return b; return null; }, b = near(g.clip);
        if (b && SWAP.has(g.clip)) { const L = ELSE[g.pose] || ELSE.up, n = Math.floor(Math.random() * L.length); for (let i = 0; i < L.length; i++) { const c = L[(n + i) % L.length]; if (c !== g.clip && RC[c] && !near(c)) { a.vc = c; break; } } if (!a.vc) a.vp = .5; }
        else if (b) { const d = mod(_o.phase - b.phase, 1); if (d < .3 || d > .7) a.vp = .5; }
      }
    }
    if (a.vc) { _o.clip = a.vc; _o.phase = u * a.tempo / RC[a.vc].dur; } else _o.phase += a.vp;
    if (_o.clip2 && a.wg && tr.i > 0 && tr.q[tr.i - 1] === a.wg) { if (a.wc) { _o.clip2 = a.wc; _o.phase2 = u * a.tempo / RC[a.wc].dur; } else _o.phase2 += a.wp; }
  }
  /** At the end of his plan with somebody still looking: he does not freeze there, but potters about a little and goes off to the next corner. */
  linger(a, g) {
    const R = Math.random, p = this.pen(a, g), N = this.nav.nooks; let here = null, hd = 1e9; for (const n of N) { const d = dist(n.x, n.z, a.x, a.z); if (n.side === Math.sign(a.x) && d < hd) { hd = d; here = n; } }
    const L = ['look', 'stand4', 'scratchEar', 'washHands', 'alert', 'sit', 'eat'], n = 1 + Math.floor(R() * 3); let k = Math.floor(R() * L.length); for (let i = 0; i < n; i++) { p.loop(L[k % L.length], 1.6 + R() * 3); k += 1 + Math.floor(R() * 5); }
    if (here) for (const q of N) { if (q.side !== here.side || q.block !== here.block || dist(q.x, q.z, a.x, a.z) < 8) continue; let x = q.x + (R() - .5) * 2, z = q.z + (R() - .5) * 1.6; if (!this.nav.clear(x, z, .3)) { x = q.x; z = q.z; } const W = this.nav.path(a.x, a.z, x, z); if (!W) continue; p.go(W.slice(1), ['walk', 'prowl', 'walk', 'sneak', 'scurry'][Math.floor(R() * 5)]); break; }
    p.loop(R() < .5 ? 'look' : 'stand4', 1); a.tr = p.tr; a.t0 = this.t; a.local = 0; a.site = null; a.ov = null; a.kind = ''; a.jump = -1; a.side = a.ox = a.oz = 0; a.tk = 9;
  }
  /** Nobody stands in anybody: raccoons keep a body's width between them and step aside for people. The one who is walking gives way first. */
  apart(h, others) {
    const L = this.list, me = this.me, fade = Math.exp(-h * 1.1), most = 2.4 * h; for (const a of L) { a.nx = a.ox * fade; a.nz = a.oz * fade; }
    for (let i = 0; i < L.length; i++) {
      const a = L[i]; if (a.re || !a.shown || a.x === undefined) continue; const as = Math.sin(a.yaw), ac = Math.cos(a.yaw);
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j]; if (b.re || !b.shown || b.x === undefined) continue; const ax = a.x - a.ox + a.nx, az = a.z - a.oz + a.nz, dx = b.x - b.ox + b.nx - ax, dz = b.z - b.oz + b.nz - az; if (dx * dx + dz * dz > 2 || Math.abs(a.y - b.y) > 1) continue;
        // Closest points of the two rods, by trying each one's ends and middle against the other
        const bs = Math.sin(b.yaw), bc = Math.cos(b.yaw); let q = 1e9, ux = 0, uz = 0;
        for (let k = 0; k < 6; k++) { const own = k < 3, m = k % 3 / 2, u = lerp(-TAIL, own ? a.long : b.long, m); let px, pz; if (own) { px = as * u; pz = ac * u; const v = clamp((px - dx) * bs + (pz - dz) * bc, -TAIL, b.long); px = dx + bs * v - px; pz = dz + bc * v - pz; } else { px = dx + bs * u; pz = dz + bc * u; const v = clamp(px * as + pz * ac, -TAIL, a.long); px -= as * v; pz -= ac * v; } const d = px * px + pz * pz; if (d < q) { q = d; ux = px; uz = pz; } }
        const d = Math.sqrt(q), need = GIRTH * 2 + .02; if (d > need + .16) continue; if (d < .02) { ux = Math.cos(a.yaw + i); uz = -Math.sin(a.yaw + i); } else { ux /= d; uz /= d; }
        const wa = a.firm ? 0 : a.way ? 1 : .2, wb = b.firm ? 0 : b.way ? 1 : .2, w = wa + wb; if (!w) continue; const g = d < need ? need - d + most * .1 : (need + .16 - d) * Math.min(1, h * 5);
        a.nx -= ux * g * wa / w; a.nz -= uz * g * wa / w; b.nx += ux * g * wb / w; b.nz += uz * g * wb / w;
      }
      if (a.firm || dist(a.x, a.z, me.x, me.z) > 45) continue;
      for (let j = -1; j < others.length; j++) { const o = j < 0 ? me.on ? me : null : others[j]; if (!o || o.visitor || o.x === undefined || o.x === null || (o.o && o.o.hide)) continue; const dx = a.x - a.ox + a.nx - o.x, dz = a.z - a.oz + a.nz - o.z; if (dx > .9 || dx < -.9 || dz > .9 || dz < -.9) continue; const v = clamp(-(dx * as + dz * ac), -TAIL, a.long), px = dx + as * v, pz = dz + ac * v, d = Math.hypot(px, pz) || .01, need = GIRTH + .27; if (d < need) { a.nx += px / d * (need - d); a.nz += pz / d * (need - d); } }
    }
    for (const a of L) if (!a.re && a.shown && a.x !== undefined) {
      let x = a.nx - a.ox, z = a.nz - a.oz; const d = Math.hypot(x, z); if (d < 1e-5) continue; if (d > most) { x *= most / d; z *= most / d; } let X = a.x + x, Z = a.z + z; if (Math.abs(a.nx) + Math.abs(a.nz) > .03 && Math.abs(a.nx) + Math.abs(a.nz) > Math.abs(a.ox) + Math.abs(a.oz) && !this.nav.clear(X, Z, .2)) { const p = this.nav.p; if (Math.hypot(p.x - a.x, p.z - a.z) > most * 1.5) continue; X = p.x; Z = p.z; } a.ox += X - a.x; a.oz += Z - a.z; a.x = X; a.z = Z; // along a wall, never into it
    }
  }
  sh(a) { return since(this.t, a.t0); }
  drop(a) { a.on = a.shown = false; a.ov = null; a.x = a.z = undefined; }

  /** People and player close ahead: 1 = stop. Also sets how far to step aside. */
  mind(a, g, k, others) {
    const me = this.me, s = Math.sin(a.yaw), c = Math.cos(a.yaw), reach = a.re ? 1.35 : .85, wide = a.re ? .55 : .36, pass = a.re ? .95 : .5, M = this.mail, n = others.length; let stop = 0, want = 0, near = 2.6;
    for (let i = -1; i < n + M.length; i++) { const o = i < 0 ? me : i < n ? others[i] : M[i - n]; if (!o || o.visitor || o.x === undefined || o.x === null) continue; const dx = o.x - a.x, dz = o.z - a.z; if (dx > 3 || dx < -3 || dz > 3 || dz < -3) continue; const f = dx * s + dz * c, l = dx * c - dz * s; if (f < -.1 || f > 2.6) continue; if (f < reach && Math.abs(l) < wide) stop = 1; if (f < near && Math.abs(l) < pass) { near = f; want = l > 0 ? l - pass : l + pass; } }
    if (k > g.T - 1.6 || g.cross) want = 0; else if (want && !this.nav.clear(a.x + c * (want), a.z - s * (want), a.re ? .9 : .24)) want = 0; this.want = clamp(want + (want ? a.side : 0), -.9, .9); return stop;
  }

  step(a, h, others) {
    const sh = this.sh(a), me = this.me, tr = a.tr; a.cool -= h; a.shy -= h; a.deaf -= h; let g, k, end = false;
    if (a.away && !a.shown) { // out of sight until things have calmed down
      if (sh > tr.T || sh - a.local > 85) { if (sh > tr.T) this.drop(a); return; } const L = a.fl, e = L[0]; a.calm = a.shy < 0 && dist(me.x, me.z, e[0], e[1]) > 9 ? a.calm + h : 0; const f = L[L.length - 1]; if (a.calm > 5 && !this.seen(a, f[0], f[1])) this.comeBack(a); else return;
    }
    if (a.ov) {
      a.ou += h; g = a.ov.at(a.ou, _o); k = a.ou - g.t;
      if (a.ou >= a.ov.T) { if (a.kind === 'flee') { a.away = true; if (!this.seen(a, _o.x, _o.z)) { a.shown = false; a.x = undefined; return; } if (a.ou > a.ov.T + .8) { a.away = false; this.linger(a, g); return; } } else if (a.kind === 'halt' && a.stuck < 5 && this.mind(a, tr.q[tr.i], 0, others)) { a.ov.T += .5; a.stuck += .5; } else end = true; }
    } else {
      const c = tr.q[tr.i], lag = sh - a.local; let n = a.local + h * (lag > .02 && !c.cross ? 1 + Math.min(a.re ? .1 : .25, lag) : 1); n = Math.max(a.local, Math.min(n, sh));
      if (c.hold && lag > .4 && n >= c.t + c.T - .03 && (lag + .4) % CYCLE > .8) { c.ex += h; n = a.local; } a.local = n; // late at the kerb: he takes the next green
      g = tr.at(n, _o); k = n - g.t;
    }
    if (!a.shown) { if (a.local < (tr.t0 || 0)) return; if (g.pose !== 'hid' && this.seen(a, _o.x, _o.z)) { if (sh > tr.T) this.drop(a); return; } a.shown = true; }
    if (!a.re) this.vary(a, g, a.ov ? a.ou : a.local);
    let { x, y, z, yaw } = _o, clip2 = _o.clip2, ph2 = _o.phase2, mix = _o.mix; const near = dist(x, z, me.x, me.z) < 40;
    if (!a.ov) {
      if (g.way && near && a.x !== undefined) { const stop = this.mind(a, g, k, others); if (!stop) a.stuck = Math.max(0, a.stuck - h * .3); a.stop = stop; } else { this.want = 0; a.stop = 0; }
      a.side += clamp(this.want - a.side, -h * .55, h * .55); x += Math.cos(yaw) * a.side; z -= Math.sin(yaw) * a.side;
    }
    x += a.ox; z += a.oz; a.way = !!g.way; a.firm = FIRM.has(g.clip) || g.mv > 0; a.long = g.clip === 'digBag' ? .28 : LONG[g.pose] ?? .06;
    if (a.tk < .45) { a.tk += h; const m = ss(0, .45, a.tk), q = a.tail; x = lerp(q.x, x, m); y = lerp(q.y, y, m); z = lerp(q.z, z, m); yaw = q.yaw + wrap(yaw - q.yaw) * m; clip2 = q.clip; ph2 = q.phase; mix = 1 - m; }
    a.x = x; a.y = y; a.z = z; a.yaw = yaw; a.clip = _o.clip; a.phase = _o.phase; a.clip2 = clip2; a.phase2 = ph2; a.mix = mix;
    if (end) { const q = a.tail; q.clip = a.clip; q.phase = a.phase; q.x = x; q.y = y; q.z = z; q.yaw = yaw; if (a.jump >= 0) { a.local = a.jump; a.side = 0; } a.ov = null; a.kind = ''; a.tk = 0; a.jump = -1; a.ox = a.oz = 0; return; }
    if (!a.ov && a.local >= tr.T) { if (g.pose === 'hid' || !this.seen(a, x, z)) this.drop(a); else if (!a.re) this.linger(a, g); return; }

    // Nothing private starts in the middle of a cross-fade, a one-off movement or a crossing.
    if (a.fright > 0) a.fright = Math.max(0, a.fright - h); if (!g.safe || mix > 0 || a.tk < .45 || a.ov && a.kind !== 'stare' && a.kind !== 'halt') return; // only those two leave him on the spot where the plan has him
    const d = dist(x, z, me.x, me.z), pose = g.pose;
    if (a.re) {
      if (a.fright === 0) { a.fright = -1; if (pose === 'up' && !g.cross) { const p = this.pen(a, g); p.once('startle').loop('stand', 1.2); this.play(a, p, 'jump'); a.cool = 20; return; } }
      if (a.ov || g.cross) return; if (a.stop && a.deaf < 0 && (pose === 'up' || pose === 'sho')) return this.halt(a, g);
      if (pose === 'up' && !g.hold && me.on && a.cool < 0 && d > 1.5 && d < 9 && k > .5) this.notice(a, g); return;
    }
    if (pose === 'loot' || g.cross) { a.fright = -1; return; }
    if (pose === 'bin') { if (a.fright === 0) { a.fright = -1; this.duck(a, g, true); } else if (!a.ov && me.on && d < (2.8 + me.v * .5) * a.nerve && a.cool < 0) this.duck(a, g, false); return; }
    if (a.fright === 0) { a.fright = -1; this.bolt(a, g); return; }
    if (me.on && (d < 1.15 || me.v > .5 && d < (pose === 'sleep' ? 1.5 : 2.3 + me.v * .4) * a.nerve)) { this.bolt(a, g); return; }
    if (a.ov) return; if (a.stop && a.deaf < 0) return this.halt(a, g);
    if (me.on && a.cool < 0 && this.quiet < 0 && d < (4.2 + me.v * .55) * a.nerve && (pose === 'up' || pose === 'four')) { this.quiet = .5 + Math.random() * 1.3; this.stare(a, g); }
  }
  /** Lets somebody pass. After a while he goes on regardless, so nobody waits for ever. */
  halt(a, g) { if (a.stuck >= 5) { a.stuck = 0; a.deaf = 5; return; } const p = this.pen(a, g); p.loop(IDLE[a.re ? 'rp' : 'rc'][g.pose], .9); a.stuck += .9; this.play(a, p, 'halt'); }

  update(t, dt, me, others) {
    const m = this.me, h = this.pt < 0 ? 0 : since(t, this.pt), jump = this.pt < 0 || h < 0 || h > 1.5; this.t = t; this.pt = t; others = others || NOBODY;
    if (me) { const v = jump || !m.on || h < 1e-4 ? 0 : Math.min(8, dist(me.x, me.z, m.x, m.z) / h); m.v += (v - m.v) * Math.min(1, h * 8); m.x = me.x; m.z = me.z; m.yaw = me.yaw || 0; m.on = true; } else m.on = false;
    if (jump) { for (const a of this.list) if (a.on) { a.ov = null; a.away = false; a.shown = false; a.x = undefined; a.side = 0; a.tk = 9; a.fright = -1; a.local = this.sh(a); if (a.local > a.tr.T) this.drop(a); } } // the page was asleep: straight back to the plan
    this.next -= h; if (this.next <= 0 || jump) { this.next = .4; this.direct(t); } this.quiet -= h; if (m.on) { this.reaper.eye.x = m.x; this.reaper.eye.z = m.z; }
    this.post -= h; if (this.post <= 0 || jump) { this.post = .4; this.mail.length = 0; if (this.list.some((a) => a.shown && a.x !== undefined && dist(a.x, a.z, m.x, m.z) < 40)) try { for (const e of DELIVERIES.at(t)) if (e.courier) this.mail.push(e.courier); } catch { /* no deliveries today */ } } // couriers on foot are not in the crowd's list
    const s = jump ? 0 : h; for (const a of this.list) if (a.on) this.step(a, s, others); if (s > 0) this.apart(s, others);
  }
  /** The nearest visitor in sight within r metres, or null. */
  near(x, z, r) { const q = this.hit; let best = null, bd = r; for (const a of this.list) if (a.shown && a.x !== undefined) { const d = dist(a.x, a.z, x, z); if (d < bd) { bd = d; best = a; } } if (!best) return null; q.kind = best.re ? 'reaper' : 'raccoon'; q.person = best.person; q.x = best.x; q.y = best.y; q.z = best.z; q.d = bd; return q; }
  onShot(x, z) { for (const a of this.list) if (a.on && a.shown && a.x !== undefined) { const d = dist(a.x, a.z, x, z); if (d < (a.re ? 45 : 60)) { a.fright = .08 + d * .003 + Math.random() * .45; a.shy = 22 + Math.random() * 12; } } }
}
const NOBODY = [];
