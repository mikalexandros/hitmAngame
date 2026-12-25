// HOW THEY COME IN. Twenty-four entrances, four for each client, staged from a seed: the way through the room, the people round
// them, the door, the lamps, the things they carry and the shots. Nobody says or mouths a word.
//
//   ready() -> false while the escorts are still loading
//   planEntrance({ id, r, who, B, first, firstClip, kind, slot }) -> Entrance, or null: then the briefing uses its plain entrance
//     first = the mark where the act begins, firstClip = what it begins with.
//   Entrance: name, was (how long it is uncut), arrive (he stands on his mark and the act begins), cut (the briefing's own shots begin), shots, pre (the shot that suits the mood first), begun (the act's first clip is already playing on arrival)
//     begin(actor)  puts everybody and everything ready        drive(time)  the client, until `arrive`
//     room(time, dt, door)  escorts, things, lamps and door, all film long        clear(p)  keeps a camera out of people and the door leaf        end()  puts all of it away, at any moment
//
// Everything is worked out beforehand as a score in seconds: where each person is follows from the time alone, so the film is the same for everybody.
// The score is staged in full, and then cut (see edit): of every shot only the stretch that matters is shown, and the film leaps from one to the next.
// So `arrive`, `cut` and the shots are seconds of the film, everything inside a score is seconds of the score, and nobody ever moves faster than he would.
import * as THREE from 'three';
import { PAL } from '../style.js';
import { Builder, mix, rng } from '../kit.js';
import { Actor } from './room.js';

let ESCORTS = null, asked = false;
import('./escorts.js').then((m) => { ESCORTS = m.ESCORTS; }).catch((e) => { console.error(e); }).finally(() => { asked = true; });
export const ready = () => asked;

const PI = Math.PI, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const ease = (k) => { k = clamp(k); return k * k * k * (k * (k * 6 - 15) + 10); }, glide = (k) => { k = clamp(k); return lerp(k, k * k * (3 - 2 * k), .7); };
const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const V = () => new THREE.Vector3();

// Places, in room space. The door hangs on the left and swings into the room; its leaf ends up along x -2.2, from z 5.2 to 4.05.
const DX = -1.55, HINGE = { x: -2.135, z: 5.22, len: 1.17, swing: 1.72 }, STEEL = 5.12;
const TABLE = { x: -.05, z: -1.42, yaw: 0 }, FRONT = { x: -.12, z: .22, yaw: PI }, CHAIR = { x: 1.758, z: -1.899, yaw: -.5 };
const POST = { r1: [-.34, 4.60], r2: [.54, 4.64], r3: [1.42, 4.60], r4: [2.35, 4.52], l1: [-2.96, 4.46], l2: [-3.66, 4.30] }; // backs to the wall, clear of the leaf

/** Seconds these took when the entrances were written, at the speed they were played at then. The clips have lost their pauses since; the film is half of what it was, not half of what is left. */
const WAS = { recover: 3.39, lookUp: 5.4, loosenTie: 3.13, collect: 4.58, survey: 4.24, silence: 3.6, headJerk: 3.90, forceUp: 3.93, rollShoulders: 3.22, oneMoment: 3.04, wipeFace: 3.93, corners: 2.1, slideDown: 3.56, pushUp: 4.10, wipeHands: 2.78, hushRoom: 2.0, easeOff: 2.59, skid: 3.21, giveUp: 2.74, letGo: 2.4, straighten: 3.06, comeUp: 4.7, tryDoor: 2.18, wake: 5.4, acknowledge: 4.04, patHand: 3.8, sink: 3.05, harden: 5.08 }, LONGER = { standUp: 1.45, turnBack: 1.64 }; // the last two by how much, since they differ from one person to the next

// ───────────────────────── one person's score ─────────────────────────
const path = (P) => {
  const o = []; for (const p of P) { const q = o[o.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > .10) o.push(p); else if (o.length > 1) o[o.length - 1] = p; }
  const C = new THREE.CatmullRomCurve3((o.length > 1 ? o : [P[0], [P[0][0], P[0][1] + .02]]).map((p) => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal'); C.arcLengthDivisions = 140; return C;
};
const FIDGETS = ['cuffs', 'checkWatch', 'rollNeck', 'scratch', 'cough', 'shrug', 'wipeBrow'], RESTING = /^(stand[23]?|standGuard2?|loiter|lineUp2?)$/;
const _a = V(), _b = V(), _q = { x: 0, z: 0, yaw: 0, v: 0 };

class Part {
  constructor(who, client = false) { this.who = who; this.client = client; this.size = client ? 1 : 1 + ((who.size || 1) - 1) * .6; /* the whole difference would lift their hands off doors and arms */ this.t = 0; this.x = DX; this.z = 6.6; this.yaw = PI; this.moves = []; this.clips = []; this.from = 1e9; this.gone = 1e9; this.slack = 0; this.saved = 0; this.actor = null; this.n = -1; this.p = { x: DX, z: 6.6, yaw: PI, v: 0 }; }
  clip(name) { const c = this.who.clips[name]; if (!c) throw new Error('no clip ' + name); return c; }
  has(name) { return !!this.who.clips[name]; }
  stride(name) { return Math.abs(this.clip(name).stride || this.who.stride || 1.4) * this.size; }
  pace(name) { return this.stride(name) / this.clip(name).dur; }
  set(t, x, z, yaw) { this.moves.push({ k: 'set', t0: t, t1: t, x, z, yaw }); this.x = x; this.z = z; this.yaw = yaw; }
  cue(t, clip, o = {}) { const own = this.who.habit?.[clip]; if (own && this.has(own)) clip = own; this.clips.push({ t, clip, fade: .3, speed: 1, at: 0, gait: false, ...o }); }
  /** Enters the picture here, at time t. */
  start(x, z, yaw, t) { this.from = t; this.t = t; this.set(t, x, z, yaw); return this; }
  wait(t) { if (t > this.t) this.t = t; return this; }

  /**
   * Walks through pts ([x, z] each) with a looping clip. v = metres a second (the clip's own by default), to = bearing at the end.
   * roll0 / roll1: already under way at the start, still going at the end. A clip with a negative stride goes backwards.
   */
  go(pts, { clip = 'walk', v = 0, to = null, roll0 = false, roll1 = false, fade = .35, turnIn = .75, turnOut = .85, at = 0 } = {}) {
    const c = this.clip(clip), curve = path([[this.x, this.z], ...pts]), len = curve.getLength(), sp = v || this.pace(clip), T0 = len / sp, up = roll0 ? 0 : Math.min(.5, T0 * .4), dn = roll1 ? 0 : Math.min(.65, T0 * .45), T = T0 + (up + dn) / 2;
    const m = { k: 'go', t0: this.t, t1: this.t + T, curve, whole: len, d0: 0, len, v: sp, up, dn, T, back: c.stride < 0, yaw0: roll0 ? null : this.yaw, to, turnIn, turnOut };
    this.moves.push(m); this.cue(this.t, clip, { fade, gait: true, at }); this.t += T; const e = this.pose(this.t, { x: 0, z: 0, yaw: 0, v: 0 }); this.x = e.x; this.z = e.z; this.yaw = to ?? e.yaw; this.slack = roll1 ? 0 : .3; return m;
  }
  /** The same walk picked up again further on, at a moment when nobody sees it: from tc on he is where he must be to end at t1. */
  pickUp(m, tc, t1, clip) {
    const T = t1 - tc, dn = Math.min(.65, T * .45), len = Math.min(m.whole * .97, m.v * (T - dn / 2)), v = len / (T - dn / 2);
    this.moves.push({ ...m, t0: tc, t1, T, up: 0, dn, len, v, d0: m.whole - len, yaw0: null }); this.cue(tc, clip, { fade: 0, gait: true, at: .3 }); this.t = t1; const e = this.pose(t1, { x: 0, z: 0, yaw: 0, v: 0 }); this.x = e.x; this.z = e.z; this.yaw = m.to ?? e.yaw; this.slack = .3;
  }
  /** Keeps a place beside somebody else: off(leader's pose, t) -> [to their left, ahead, turned by]. lag = seconds behind them. */
  follow(lead, off, { clip = 'walkFast', t0 = this.t, t1, lag = 0, fade = .3 } = {}) {
    if (this.from > t0) this.from = t0; this.moves.push({ k: 'by', t0, t1: t1 + lag, lead, off, lag }); this.cue(t0, clip, { gait: true, fade, at: (lag * 3.7 + .13) % 1 }); this.t = t1 + lag; const e = this.pose(this.t, { x: 0, z: 0, yaw: 0, v: 0 }); this.x = e.x; this.z = e.z; this.yaw = e.yaw; this.slack = .15; return this;
  }
  /** Plays a clip once on the spot, all of it. Steps and turns that belong to the clip are kept. Returns { t0, t1, hit } in seconds of the film. */
  do(name, { fade = .3, speed = 1, slack = this.slack } = {}) {
    const c = this.clip(name), t0 = this.t - slack, d = c.dur / speed; this.cue(t0, name, { fade, speed }); this.saved += Math.max(0, (WAS[name] ?? c.dur * (LONGER[name] || 0)) - d); this.slack = 0; this.t = t0 + d;
    if (c.travel && c.once) { const g = c.travel, to = g.to || [0, 0], s = Math.sin(this.yaw) * this.size, k = Math.cos(this.yaw) * this.size, y = g.yaw || 0; if (y || to[0] || to[1]) { this.set(this.t, this.x + to[0] * k + to[1] * s, this.z - to[0] * s + to[1] * k, this.yaw + y); this.cue(this.t, this.has(c.ends) ? c.ends : 'stand', { fade: .25 }); } }
    return { t0, t1: this.t, hit: t0 + (c.hit ?? .5) * d };
  }
  /** Stays in a loop for dur seconds; without dur, for as long as the film needs. */
  hold(name, dur = 0, { fade = .4, speed = 1, at = 0 } = {}) { const t0 = this.t - this.slack; this.clip(name); this.cue(t0, name, { fade, speed, at, open: !dur }); this.slack = 0; this.t = t0 + dur; return { t0, t1: this.t }; }
  /** Whoever has nothing to do for a while finds something: small things of their own, between the holds that stay open. end = how long the film may last. */
  restless(r, end) {
    if (this.fussed || this.client || this.who.kind === 'captive') return; this.fussed = true; const can = FIDGETS.filter((n) => this.who.clips[n]?.once); if (!can.length) return;
    for (let i = 0; i < this.clips.length; i++) {
      const e = this.clips[i]; if (!e.open || !RESTING.test(e.clip)) continue; const stop = Math.min(this.gone, i + 1 < this.clips.length ? this.clips[i + 1].t : end), add = []; let t = e.t + 1.4 + r() * 3.2;
      for (;;) { const n = can[Math.floor(r() * can.length)], d = this.who.clips[n].dur; if (t + d + .7 > stop) break; add.push({ ...e, t, clip: n, fade: .35, speed: 1, at: 0, open: false }, { ...e, t: t + d - .1, fade: .4, at: r(), open: false }); t += d + 3.5 + r() * 6; }
      this.clips.splice(i + 1, 0, ...add); i += add.length;
    }
  }

  pose(t, o = _q) {
    let m = null; for (const q of this.moves) if (q.t0 <= t + 1e-6 && (!m || q.t0 >= m.t0)) m = q; m = m || this.moves[0]; o.v = 0; if (!m) { o.x = this.x; o.z = this.z; o.yaw = this.yaw; return o; }
    if (m.k === 'set') { o.x = m.x; o.z = m.z; o.yaw = m.yaw; return o; }
    if (m.k === 'by') {
      const at = (u, w) => { m.lead.pose(u - m.lag, w); const f = m.off(w, u), s = Math.sin(w.yaw), c = Math.cos(w.yaw); w.x += f[0] * c + f[1] * s; w.z += -f[0] * s + f[1] * c; w.yaw += f[2] || 0; return w; }, u = Math.min(t, m.t1), w = { x: 0, z: 0, yaw: 0, v: 0 };
      at(u - .06, w); const x = w.x, z = w.z; at(u, w); o.x = w.x; o.z = w.z; o.yaw = w.yaw; o.v = t > m.t1 ? 0 : Math.hypot(w.x - x, w.z - z) / .06; return o;
    }
    const s = clamp(t - m.t0, 0, m.T), v = m.v; let d; if (m.up > 0 && s < m.up) { d = v * s * s / m.up / 2; o.v = v * s / m.up; } else if (m.dn > 0 && s > m.T - m.dn) { const r = m.T - s; d = m.len - v * r * r / m.dn / 2; o.v = v * r / m.dn; } else { d = v * (s - m.up / 2); o.v = v; }
    const u = clamp((m.d0 + d) / m.whole); m.curve.getPointAt(u, _a); m.curve.getTangentAt(clamp(u, .002, .998), _b); o.x = _a.x; o.z = _a.z; let y = Math.atan2(_b.x, _b.z) + (m.back ? PI : 0);
    if (m.yaw0 != null) y += turn(y, m.yaw0) * (1 - ease(s / m.turnIn)); if (m.to != null) y += turn(y, m.to) * ease((s - m.T + m.turnOut) / m.turnOut); o.yaw = y; return o;
  }
  /** The first moment after t at which they pass z going out (or, with way = -1, coming in). */
  passes(z, t = this.from, way = -1) { const o = { x: 0, z: 0, yaw: 0, v: 0 }; for (let u = t; u < t + 30; u += .05) { this.pose(u, o); if ((o.z - z) * way > 0) return u; } return t; }

  /** time = seconds of the score. leap = the film has just cut to another moment: straight into the middle of whatever goes on there. solid(p, r) keeps feet out of the furniture. */
  drive(time, leap = false, solid = null) {
    const A = this.actor; if (!A) return; const on = time >= this.from && time < this.gone; if (A.mesh.visible !== on) A.show(on); if (!on) return; const p = this.pose(time, this.p), walks = (e) => e && e.gait;
    let k = this.n; while (k + 1 < this.clips.length && this.clips[k + 1].t <= time) k++;
    if (solid && walks(this.clips[k]) && p.v > .02) { const x = p.x, z = p.z, w = Math.min(1, p.v / .6); solid(p, .21); p.x = x + (p.x - x) * w; p.z = z + (p.z - z) * w; }
    if (leap) { let i = -1; while (i + 1 < this.clips.length && this.clips[i + 1].t <= time) i++; if (i >= 0) { const e = this.clips[i], c = this.clip(e.clip), ph = e.at + (time - e.t) * e.speed / c.dur; A.play(e.clip, { fade: 0, speed: e.speed, at: c.once ? clamp(ph) : ph - Math.floor(ph), root: p }); this.n = i; } }
    while (this.n + 1 < this.clips.length && this.clips[this.n + 1].t <= time) { const first = this.n < 0, e = this.clips[++this.n]; A.play(e.clip, { fade: first ? 0 : e.fade, speed: e.speed, at: e.at, root: p }); }
    A.pos.set(p.x, 0, p.z); A.yaw = p.yaw; const e = this.clips[this.n]; if (walks(e) && A.clip === e.clip) A.cur.speed = Math.max(.12, p.v * this.clip(e.clip).dur / this.stride(e.clip));
  }
  /** A clip that may be a loop or a single action: loops last dur seconds. */
  act(name, dur, o = {}) { const c = this.clip(name); if (c.once) return this.do(name, o); const h = this.hold(name, dur, o); return { ...h, hit: h.t0 }; }
  /** The first of these clips that they have. */
  any(...names) { return names.find((n) => this.has(n)) || 'stand'; }
}

// ───────────────────────── things ─────────────────────────
// Things in a hand are modelled for a right hand hanging down: y up, the palm on their +x side, fingers along -y. Things for two hands and the rest round their own middle.
const MAKE = {
  phone: (b) => { b.paint(PAL.ink, { gloss: .6 }).box({ w: .009, h: .148, d: .072, x: .024, y: -.160, z: .008, ch: .003 }); b.paint(mix(PAL.glassBlue, PAL.white, .5), { glow: .35, gloss: .5 }).box({ w: .001, h: .134, d: .064, x: .0292, y: -.153, z: .008 }); },
  folder: (b) => { b.paint(mix(PAL.umber, PAL.ochre, .35), { gloss: .12 }).box({ w: .012, h: .315, d: .235, x: .030, y: -.215, z: .050, ch: .003 }); b.paint(PAL.cream).box({ w: .007, h: .300, d: .222, x: .0305, y: -.210, z: .056 }); b.paint(PAL.oxblood).box({ w: .0135, h: .020, d: .237, x: .030, y: -.150, z: .050 }); },
  case: (b) => {
    const s = mix(PAL.steel, PAL.slate, .45); b.paint(s, { gloss: .45, k: .8 }).box({ w: .44, h: .26, d: .20, y: -.13, ch: .012 }); b.paint(PAL.steel, { gloss: .7 }).box({ w: .446, h: .012, d: .206, y: .022, ch: .003 });
    for (const x of [-.213, .213]) for (const z of [-.093, .093]) { b.paint(PAL.steel, { gloss: .65, k: .9 }).box({ w: .030, h: .034, d: .030, x, y: -.132, z, ch: .006 }); b.box({ w: .030, h: .034, d: .030, x, y: .098, z, ch: .006 }); }
    for (const x of [-.125, .125]) { b.paint(PAL.ink, { gloss: .3 }).box({ w: .046, h: .058, d: .012, x, y: 0, z: .103, ch: .003 }); b.paint(PAL.ochre, { gloss: .6 }).box({ w: .022, h: .030, d: .008, x, y: .010, z: .111, ch: .002 }); }
    b.paint(PAL.ink, { gloss: .25 }).tube([[-.075, .126, 0], [-.070, .158, 0], [0, .166, 0], [.070, .158, 0], [.075, .126, 0]], .010, 8);
  },
  stack: (b) => { for (let i = 0; i < 5; i++) b.paint(mix(PAL.white, PAL.cream, .3 + .1 * (i % 3)), { k: .92 }).at({ x: .004 * ((i * 7) % 5 - 2), y: .004 * ((i * 3) % 5 - 2), z: .008 * (i - 2), rz: .035 * ((i * 5) % 4 - 1.5) }, () => b.box({ w: .215, h: .300, d: .0068, y: -.15, ch: .001 })); },
  sheet: (b) => { b.paint(mix(PAL.white, PAL.cream, .35), { k: .95 }).box({ w: .210, h: .0016, d: .297 }); b.paint(PAL.slate); for (let i = 0; i < 9; i++) b.box({ w: .15 - .035 * ((i * 5) % 3), h: .0003, d: .0035, x: -.012 * ((i * 5) % 3), y: .0016, z: -.115 + i * .026 }); },
  cable: (b) => {
    b.paint(PAL.ink, { gloss: .35 }); b.tube([[-.42, .008, -.62], [-.62, .008, -.46], [-.95, .008, -.42], [-1.30, .010, -.52], [-1.42, .10, -.58], [-1.44, .34, -.60]], .0065, 7); b.tube([[.16, .008, -.60], [.24, .008, -.54], [.32, .008, -.60]], .0065, 7);
    const c = []; for (let i = 0; i <= 40; i++) { const a = PI + i / 40 * PI * 5, q = .088 + .012 * i / 40; c.push([.42 + Math.cos(a) * q, .008 + i * .0007, -.62 + Math.sin(a) * q]); } b.tube(c, .0065, 7); b.paint(PAL.cream, { gloss: .2 }).box({ w: .055, h: .038, d: .16, x: -.72, y: 0, z: -.30, ch: .006 });
  },
  loop: (b) => { b.paint(PAL.ink, { gloss: .35 }).tube([[-.42, .008, -.62], [-.32, .022, -.70], [-.22, .13, -.78], [-.15, .232, -.80], [-.07, .16, -.77], [.04, .030, -.68], [.16, .008, -.60]], .0065, 7); },
  slack: (b) => { b.paint(PAL.ink, { gloss: .35 }).tube([[-.42, .008, -.62], [-.30, .008, -.74], [-.14, .008, -.66], [0, .008, -.74], [.16, .008, -.60]], .0065, 7); },
};
const HEAD = ['head', 'neck'], WATCHING = /^(stand[23]?|standGuard2?|loiter|lineUp2?|supportStand|pleadStand|standFolder|standPhone)$/;
const HELD = [['rHand', 'rightHand', 'handR'], ['lHand', 'leftHand', 'handL']], rooms = new WeakMap(); // room -> what has been built for it: { actors: Map, things: Map }
const store = (B) => { let s = rooms.get(B); if (!s) rooms.set(B, s = { actors: new Map(), things: new Map(), geo: new Map() }); return s; };
/** Built on first use, kept for the next round. n = the how-manieth of its kind. */
function thing(B, name, n = 0) {
  const s = store(B), key = `${name}:${n}`; let m = s.things.get(key); if (m) return m;
  if (name === 'puff') {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(70 * 3), 3)); m = new THREE.Points(g, new THREE.PointsMaterial({ size: .013, color: PAL.lamp, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  } else { let g = s.geo.get(name); if (!g) { const b = new Builder(); MAKE[name](b); s.geo.set(name, g = b.geometry()); } m = new THREE.Mesh(g, B.material); }
  m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; B.group.add(m); s.things.set(key, m); return m;
}

// ───────────────────────── the way through the room ─────────────────────────
const sideOf = (p) => (p.z > 2.4 ? 'D' : p.x < -1.95 ? 'L' : p.x > 1.95 ? 'R' : p.z < -1.2 ? 'B' : 'F');
/** From anywhere to a mark, always round the left end of the table: nothing stands there. */
function way(a, b) {
  const A = sideOf(a), E = sideOf(b), P = [], corner = () => { P.push([-2.44, -1.05], [-2.24, -1.62]); if (b.z > -2.3) P.push([-1.55, -1.80]); }; // wide enough round the table for a hip
  if (A === 'D' || A === 'F') { if (a.z > 3.8) P.push([-1.58, 3.6]); if (a.z < 1.0 && A === 'F') P.push([-.24, 1.05], [-.95, 1.66]); if (E !== 'F' && E !== 'D') { P.push([-2.18, a.z > 2.2 ? 2.0 : 1.4]); if (E !== 'L' || b.z < 0) P.push([-2.54, .50]); if (E === 'B' || E === 'R') corner(); if (E === 'R') P.push([1.45, -1.70], [2.30, -1.56]); } }
  else if (A !== E) { if (A === 'L' && a.z > -.9) corner(); if (A === 'R') P.push([2.30, -1.56]); if ((A === 'L' && E === 'R') || (A === 'R' && E === 'L')) P.push([0, -1.84]); if (E === 'L' && b.z > -.9) P.push([-1.55, -1.80], [-2.24, -1.62], [-2.44, -1.05]); if (E === 'R') P.push([2.30, -1.56]); }
  P.push([b.x, b.z]); return P;
}
const TO_FRONT = [[-1.58, 3.9], [-1.15, 2.85], [-.36, 1.6], [-.13, .90], [FRONT.x, FRONT.z]];

// ───────────────────────── cameras ─────────────────────────
const m3 = (a, b, k, o) => o.set(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));
/** From p0 to p1 while looking from l0 to l1, lens f0 to f1. */
const cam = (p0, p1, l0, l1, f0, f1 = f0, e = glide) => (S, u, o) => { const k = e(u); m3(p0, p1, k, o.pos); m3(l0, l1, k, o.look); o.fov = lerp(f0, f1, k); };
/** The same, but the eye stays on the client's face. dy lowers the frame, wide = part of the way towards a fixed point that is kept in the picture as well. */
const on = (p0, p1, f0, f1 = f0, { dy = -.10, to = null, wide = 0 } = {}, e = glide) => (S, u, o) => { const k = e(u); m3(p0, p1, k, o.pos); o.look.copy(S.head); o.look.y += dy; if (to) o.look.lerp(_a.set(to[0], to[1], to[2]), wide); o.fov = lerp(f0, f1, k); };
/** The eye on somebody else, at height h; lead = part of the way towards the client. */
const onto = (part, h, p0, p1, f0, f1 = f0, lead = 0) => (S, u, o) => { const k = glide(u); m3(p0, p1, k, o.pos); o.look.set(part.p.x, h, part.p.z); if (lead) { _a.copy(S.head); _a.y = h; o.look.lerp(_a, lead); } o.fov = lerp(f0, f1, k); };

// ───────────────────────── the stage ─────────────────────────
const FLING = (k) => { const q = Math.min(1, k / .42); return (1 - (1 - q) ** 2) * (1 - .10 * Math.sin(PI * clamp((k - .42) / .58))); }, SHOVE = (k) => .40 * ease(k / .38) + .60 * ease((k - .44) / .56);
const sweeps = (p) => p.z > 5.05 ? Math.abs(p.x - DX) < .85 && p.z < 5.65 : p.x > -2.42 && Math.hypot(p.x - HINGE.x, p.z - HINGE.z) < HINGE.len + .27;
const value = (K, t) => { if (t <= K[0][0]) return K[0][1]; for (let i = 1; i < K.length; i++) if (t < K[i][0]) return lerp(K[i - 1][1], K[i][1], ss(K[i - 1][0], K[i][0], t)); return K[K.length - 1][1]; };

class Entrance {
  constructor(o) {
    Object.assign(this, o); this.me = new Part(o.who, true); this.folk = []; this.doors = []; this.wheels = []; this.tracks = {}; this.stirs = []; this.props = []; this.shots = []; this.unseen = []; this.used = {}; this.from = {}; this.closing = null;
    this.arrive = 0; this.cut = 0; this.pre = null; this.begun = false; this.now = 0; this.leaps = [{ f: 0, s: 0 }]; this.now_ = null; this.meAt = this.allAt = null; this.was = 0; this.face = V();
  }
  v(a, b) { return a + (b - a) * this.r(); }
  chance(k) { return this.r() < k; }
  /** One more person out of escorts.js, never the same face twice in a row. */
  cast(kind) {
    const E = ESCORTS && ESCORTS[kind]; if (!E) throw new Error('no escort ' + kind); const L = E.looks && E.looks.length ? E.looks : [E]; if (!(kind in this.used)) { this.used[kind] = 0; this.from[kind] = Math.floor(this.r() * L.length) % L.length; }
    const n = this.used[kind]++, i = (this.from[kind] + n) % L.length, who = L[i] && L[i].build && L[i].clips ? L[i] : E, p = new Part(who); p.key = `${kind}:${i}:${Math.floor(n / L.length)}`; this.folk.push(p); return p;
  }
  // The door. how: ease, FLING (flung, kicked: it hits its stop and comes back a little) or SHOVE (a shoulder, twice).
  open(t0, dur = 1.6, to = 1, how = ease) { this.doors.push({ t0, dur, to, how }); }
  wheel(t0, dur = 1.2, turns = 1.25) { this.wheels.push({ t0, dur, turns }); }
  /** Closes as soon after t as nobody stands in its way. */
  shut(t, dur = 1.5) { this.closing = { t, dur }; }
  doorAt(t) { let a = this.ajar || 0; for (const e of this.doors) { if (t < e.t0) break; const k = clamp((t - e.t0) / e.dur); a = lerp(a, e.to, k >= 1 ? 1 : e.how(k)); } return a; }
  // Light: 0..3 the lamps, 4 the one over the door, 'air' the shadows, 'day' the corridor. keys = [[seconds, strength], ...]
  light(which, keys) { this.tracks[which] = keys; }
  stir(t, k) { this.stirs.push({ t, k, done: false }); }
  /** A shot from t0 until the next one begins. from = where in that stretch the film comes in (it stays as long as it can afford), w = how much of the time it deserves; the smallest goes first when there is too little. */
  shot(t0, fn, { from = t0, w = 1 } = {}) { this.shots.push({ name: 'entry', fn, t0, t1: 0, from, w }); }
  /** Something to put in order while nobody is looking: fn(t). */
  aside_(fn) { this.unseen.push(fn); }

  // Things. place(t, mesh, before) sets the matrix and says whether it is to be seen.
  prop(name, n, place) { this.props.push({ mesh: thing(this.B, name, n), place }); }
  /** In somebody's hand: turns = [[t, part, side (0 right, 1 left)], ...]. It passes from one to the next in a fifth of a second. */
  inHand(name, turns, until = 1e9, n = 0) {
    const M = [new THREE.Matrix4(), new THREE.Matrix4()], F = new THREE.Matrix4().makeScale(-1, 1, 1), P = V(), Q = new THREE.Quaternion(), S = V(), P2 = V(), Q2 = new THREE.Quaternion();
    const grab = (w, out) => { const A = w[1].actor; if (!A || !A.mesh.visible || !A.grip(HELD[w[2]], out)) return false; if (w[2] === 1) out.multiply(F); return true; };
    this.prop(name, n, (t, mesh) => {
      if (t < turns[0][0] || t > until) return false; let i = 0; while (i + 1 < turns.length && turns[i + 1][0] <= t) i++; if (!grab(turns[i], M[0])) return false;
      const k = i ? ss(0, .20, t - turns[i][0]) : 1; if (k < 1 && turns[i][2] === turns[i - 1][2] && grab(turns[i - 1], M[1])) { M[1].decompose(P, Q, S); M[0].decompose(P2, Q2, S); mesh.matrix.compose(P.lerp(P2, k), Q.slerp(Q2, k), S); } else mesh.matrix.copy(M[0]); return true;
    });
  }
  /** Dust that jumps up from where something landed. */
  puff(t0, x, y, z, w = .3, up = 1) {
    const q = rng(Math.floor(this.r() * 1e6) + 1), N = 70, v = Array.from({ length: N }, () => { const a = q() * PI * 2, s = .15 + q() * .75; return [Math.cos(a) * s * .8, (.12 + q() * .62) * up, Math.sin(a) * s * .55, (q() - .5) * w, q()]; });
    this.prop('puff', this.props.filter((p) => p.mesh.isPoints).length, (t, mesh) => { const s = t - t0; if (s < 0 || s > 4.5) return false; const g = mesh.geometry.attributes.position, d = (1 - Math.exp(-2.6 * s)) / 2.6; for (let i = 0; i < N; i++) { const e = v[i]; g.setXYZ(i, x + e[3] + e[0] * d, up > 0 ? y + Math.max(0, e[1] * d - .045 * s * s * (.4 + e[4])) : Math.max(.01, y + e[1] * d - .10 * s * s * (.4 + e[4])), z + e[2] * d); } g.needsUpdate = true; mesh.material.opacity = .42 * ss(0, .06, s) * (1 - ss(.9, 4.5, s)); mesh.matrix.identity(); return true; });
  }

  // People who come and go.
  /** Through the door at time t, lane metres right of its middle, and on along pts. */
  enter(p, t, pts, { clip = p.any(p.who.gait, 'walk'), lane = 0, to = null, z = 7.0, v = 0, roll1 = false, fade = .35 } = {}) { p.start(DX + lane, z, PI, t); const m = p.go([[DX + lane, 4.9], ...pts], { clip, v, to, roll0: true, roll1, fade }); return m; }
  /** Out through the door again and gone. */
  leave(p, t, { clip = p.any(p.who.gait, 'walk'), v = 0, via = [] } = {}) { // via = points on the way, to keep clear of somebody
    p.wait(t); const P = [...via]; if (p.x > -1.0 && p.z > 3.9) P.push([-1.02, 4.12]); else if (p.x < -2.4 && p.z > 3.2) P.push([-2.50, 3.62], [-1.72, 3.80]); else P.push([DX + .06, 3.95]);
    while (P.length > 1 && Math.hypot(P[0][0] - p.x, P[0][1] - p.z) < .3) P.shift(); // already there: a point under their own feet says nothing about which way to turn
    const a = turn(p.yaw, Math.atan2(P[0][0] - p.x, P[0][1] - p.z)), n = Math.abs(a) > 2.3 ? (a > 0 ? 'turnLeave' : 'turnLeaveR') : Math.abs(a) > 1.1 ? (a > 0 ? 'turnL' : 'turnR') : ''; if (n && p.has(n)) p.do(n, { speed: 1.15 }); // on their own feet, the shorter way round
    p.go([...P, [DX + .02, 4.85], [DX, 5.6], [DX, 8.1]], { clip, v, roll1: true }); p.gone = p.t;
  }
  /** With their back to the wall by the door, from a moment when nobody is looking. */
  post(p, name) { this.aside_((t) => { if (p.gone < t) return; const [x, z] = POST[name]; p.moves = p.moves.filter((m) => m.t0 < t); p.clips = p.clips.filter((c) => c.t < t); p.set(t, x, z, PI); p.cue(t, p.who.kind === 'captive' ? 'stand' : p.any('standGuard', 'stand'), { fade: 0, at: this.r(), open: true }); p.t = t; }); }

  /** On to the mark where the act begins. see = how much of that walk is worth showing, away = how long the rest of it takes, which nobody gets to see. */
  toAct({ clip = 'walk', v = 0, see = 1.0, away = this.v(1.9, 2.3), fade = .35, at = 0, jump = false } = {}) {
    const me = this.me, b = this.first, d = Math.hypot(b.x - me.x, b.z - me.z); let hidden, look0 = null; // look0 = when the cameras look away
    if (d < .6 || jump) { // the cut itself does it
      if (jump && d >= .6) { const a = look0 = me.t, m = me.go(way(me, b), { clip, v, to: b.yaw, fade, at }); hidden = a + .12; if (m.T > away + 1.4) me.pickUp(m, hidden, a + away + 1.25, clip); this.cut = Math.min(a + away, me.t - .3); this.arrive = me.t; }
      else { hidden = this.cut = this.arrive = me.t + .05; me.t = this.arrive; me.set(this.arrive, b.x, b.z, b.yaw); me.cue(this.arrive, this.firstClip || 'stand', { fade: 0 }); this.begun = !!this.firstClip; }
    } else {
      const m = me.go(way(me, b), { clip, v, to: b.yaw, fade, at });
      if (m.T > see + away + 1.5) { const a = look0 = m.t0 + see, c = a + away; hidden = a + .12; me.pickUp(m, hidden, c + this.v(1.1, 1.4), clip); this.cut = c; }
      else { this.cut = Math.max(m.t0 + .5, me.t - 1.1); hidden = this.cut; }
      this.arrive = me.t;
    }
    if (!this.begun && this.firstClip) { me.cue(this.arrive - .32, this.firstClip, { fade: .42 }); this.begun = true; }
    for (const f of this.unseen) f(hidden);
    if (this.closing) { // when the way is clear
      const q = { x: 0, z: 0, yaw: 0, v: 0 }, all = [me, ...this.folk], busy = (u) => all.some((p) => u >= p.from && u < p.gone && sweeps(p.pose(u, q))); let t = this.closing.t; const D = this.closing.dur, end = t + 25;
      for (; t < end; t += .1) { let ok = true; for (let u = t; u <= t + D * .9; u += .15) if (busy(u)) { ok = false; break; } if (ok) break; }
      this.open(t, D, 0); this.wheel(t + D - .1, 1.1, -this.wheels.reduce((s, e) => s + e.turns, 0)); // back to where it stood, whatever was done to it
    }
    // The long way round the table used to be covered by a look at something else. The cut does that now.
    this.edit(look0 ?? this.cut);
  }
  /** From the score to the film: half as long, by leaving out. Nothing is hurried; what stays is the moment each shot was made for. */
  edit(end) {
    let S = this.shots.filter((s) => s.t0 < end - .3).sort((a, b) => a.t0 - b.t0); S.forEach((s, i) => { s.t1 = i + 1 < S.length ? S[i + 1].t0 : end; });
    const was = this.was = this.arrive, lead = Math.min(1.05, was - this.cut), room = clamp((was + this.me.saved) * .5 - lead, 2.8, 7.2);
    while (S.length > 1 && room / S.length < 1.4) { let i = 0; S.forEach((s, k) => { if (s.w < S[i].w) i = k; }); S.splice(i, 1); }
    for (const s of S) { s.a = clamp(s.from, s.t0, Math.max(s.t0, s.t1 - 1.15)); s.max = Math.max(1.15, s.t1 - s.a); s.len = s.max; }
    let left = room, open = S.slice(); // shares by weight; whoever has less to show than his share passes the rest on
    while (open.length) { const w = open.reduce((a, s) => a + s.w, 0), l = left, full = open.filter((s) => l * s.w / w >= s.max); if (!full.length) { for (const s of open) s.len = Math.max(1.15, l * s.w / w); break; } for (const s of full) left -= s.max; open = open.filter((s) => !full.includes(s)); }
    let f = 0, at = -1; this.leaps = []; for (const s of S) { const a = Math.max(s.a, at); this.leaps.push({ f, s: a }); s.t0 = f; f += s.len; s.t1 = f; at = a + s.len; }
    this.leaps.push({ f, s: was - lead }); this.shots = S; this.cut = f; this.arrive = f + lead;
  }
  /** Seconds of the score at a moment of the film. */
  score(film) { let g = this.leaps[0]; for (const q of this.leaps) if (film >= q.f) g = q; this.now_ = g; return g.s + film - g.f; }
  leapt(before) { const g = this.now_; return !before || (g !== before && Math.abs((g.s - g.f) - (before.s - before.f)) > .02); }

  // ───── for the film ─────
  begin(actor) {
    const B = this.B, S = store(B), figures = B.material.uniforms.figures.value; this.me.actor = actor; for (const f of this.folk) f.restless(this.r, this.was + 12); actor.show(false); const p = this.me.pose(this.me.from); actor.pos.set(p.x, 0, p.z); actor.yaw = p.yaw;
    this.folk.forEach((f, i) => { let a = S.actors.get(f.key); if (!a) S.actors.set(f.key, a = new Actor(B.group, f.who, { like: B.material, lod: B.low ? 1 : 0, scale: f.size })); a.figure = figures[i + 1] || null; a.show(false); f.actor = a; f.pose(f.from, f.p); });
    for (const q of S.things.values()) q.visible = false; this.meAt = this.allAt = null; const solids = B.bodies ? B.bodies() : []; for (const f of this.folk) f.actor.solids = solids;
  }
  /** Both of these are called with seconds of the film. */
  drive(film) { const t = this.score(film), leap = this.leapt(this.meAt); this.meAt = this.now_; this.me.drive(t, leap, this.B.resolve); }
  room(film, dt, door = true) {
    const time = this.score(film), leap = this.leapt(this.allAt); this.allAt = this.now_; this.now = time; const B = this.B, T = this.tracks;
    if (door) { let w = 0; for (const e of this.wheels) w += e.turns * ease((time - e.t0) / e.dur); const k = this.doorAt(time); B.door.set(k, w); B.door.day(k > 0 ? (T.day ? value(T.day, time) : .045) : 0); }
    for (let i = 0; i < 5; i++) if (T[i]) B.light.set(i, value(T[i], time)); if (T.air) B.light.air(value(T.air, time));
    for (const s of this.stirs) if (!s.done && time >= s.t) { s.done = true; B.stir(s.k); }
    const him = this.me.actor, seen = him && him.mesh.visible; if (seen) { him.bone(HEAD, this.face, .92); this.face.y += .07; }
    for (const p of this.folk) { p.drive(time, leap, B.resolve); const a = p.actor; if (!a || !a.mesh.visible) continue; if (a.look) a.look(seen && WATCHING.test(a.clip) ? this.face : null, .75, 3); a.update(dt); } // whoever only stands there keeps an eye on the one who pays
    for (const q of this.props) { q.mesh.visible = q.place(time, q.mesh); if (q.mesh.visible) q.mesh.matrixWorldNeedsUpdate = true; }
  }
  /** A camera keeps half a metre from everybody and from the leaf of the door. */
  clear(p) {
    const push = (x, z, min) => { const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz) || .001; if (d < min) { p.x += dx / d * (min - d); p.z += dz / d * (min - d); } };
    for (const f of this.folk) if (f.actor && f.actor.mesh.visible) push(f.p.x, f.p.z, .50);
    const k = this.B.door.open; if (k > .02) { const a = k * HINGE.swing, ux = Math.cos(a), uz = -Math.sin(a), s = clamp((p.x - HINGE.x) * ux + (p.z - HINGE.z) * uz, 0, HINGE.len); push(HINGE.x + ux * s, HINGE.z + uz * s, .30); }
  }
  end() { for (const f of this.folk) if (f.actor) { f.actor.show(false); if (f.actor.look) f.actor.look(null); } for (const q of store(this.B).things.values()) q.visible = false; this.B.light.reset(); }
}

// ───────────────────────── the entrances ─────────────────────────
const NIGHT = (E, k = .03) => { for (const i of [0, 1, 2, 3]) E.light(i, [[0, k]]); };
const STAGE = {
  executive: {
    // Hurries in amid his people, finishes his call among them, and sends them out.
    entourage(E) {
      const { me } = E, S = { x: -1.32 + E.v(-.08, .08), z: 2.05, yaw: 2.03 }, t0 = E.v(.75, 1.05), more = Math.floor(E.v(1, 3.999)); E.wheel(t0 - .75, .7); E.open(t0 - .15, .95, 1, SHOVE); E.stir(t0, 1.6);
      me.start(DX, 7.1, PI, t0 + .15); me.go([[DX, 4.9], [-1.60, 3.7], [S.x, S.z]], { clip: 'stridePhone', to: S.yaw, roll0: true, turnOut: 1.0 });
      const local = (l, a) => [S.x + l * Math.cos(S.yaw) + a * Math.sin(S.yaw), S.z - l * Math.sin(S.yaw) + a * Math.cos(S.yaw)], face = (q) => Math.atan2(S.x - q[0], S.z - q[1]);
      const book = E.cast('aide'), hand = E.cast(E.chance(.5) ? 'aide' : 'driver'), b = local(-1.04, .10), v = me.pace('stridePhone'), end = me.t;
      book.follow(me, (w, u) => { const k = ss(5.4, 4.0, w.z); return [lerp(-.25, -.62, k), lerp(-.80, -.42, k), .95 * ss(end - .9, end, u)]; }, { clip: book.any('showFolderWalk', 'walkFast'), t0: t0 + .15, t1: end }); book.act('showFolder', 2.2, { fade: .35 }); book.hold(book.any('standFolder', 'stand')); // at his right shoulder all the way, the folder open
      E.enter(hand, t0 + 1.10, [[-1.30, 3.8], [-.84, 3.40], b], { clip: 'walkFast', to: face(b), v: v * 1.02, lane: -.10 });
      const rest = []; for (const [i, q] of [[.62, -1.05], [-.10, -1.42], [-.92, -1.72]].slice(0, more).entries()) { const p = E.cast(i === 1 ? 'aide' : 'guard'), w = local(q[0], q[1]); E.enter(p, t0 + 1.62 + i * .56, [[-1.62, 3.75], w], { clip: 'walkFast', to: S.yaw + E.v(-.3, .3), v: v * .98, lane: i % 2 ? .12 : -.08 }); p.hold(i === 1 ? 'stand' : p.any('standGuard', 'stand'), 0, { at: E.r() }); rest.push(p); }
      const c = me.clip('phoneAway'), give = me.do('phoneAway'), free = give.t0 + (c.free ?? .57) * c.dur, take = hand.clip('takePhone'); hand.hold('stand'); hand.wait(Math.max(hand.t, free - (take.hit ?? .5) * take.dur)); hand.slack = 0; hand.act('takePhone', 1.4); hand.hold(hand.any('standPhone', 'stand'));
      const go = me.do('dismiss'), out = [...rest].reverse().concat(hand, book); out.forEach((p, i) => E.leave(p, Math.max(p.t, go.hit + .25 + i * .62 + (p === book ? .9 : 0)), { clip: E.chance(.6) ? 'walk' : 'walkFast' })); E.shut(go.t1 + 1, 1.5);
      E.inHand('phone', [[0, me, 0], [free, hand, 0]]); E.inHand('folder', [[0, book, 1]]);
      const first = E.chance(.5); E.shot(0, first ? cam([2.55, 1.42, 3.45], [1.95, 1.38, 2.95], [-1.45, 1.22, 4.6], [-1.32, 1.22, 2.4], 40, 35) : cam([.55, .52, 1.10], [.95, 1.22, 1.30], [-1.50, 1.10, 4.9], [-1.35, 1.32, 2.3], 38, 36, ease), { from: t0 + .5, w: 1.1 });
      E.shot(give.t0 + .15, on([.42, 1.43, .98], [.16, 1.43, 1.16], 29, 25, { dy: -.13 }), { w: 1.15 }); E.shot(go.hit - .35, cam([1.05, 1.52, -2.05], [.80, 1.50, -1.85], [-1.35, 1.10, 2.7], [-1.45, 1.10, 3.3], 40, 38), { w: 1 }); E.toAct({ see: 1.5 });
    },
    // The door flies open; straight at the table, both fists down.
    storm(E) {
      const { me } = E, front = E.chance(.6), t0 = E.v(1.5, 2.0); E.wheel(t0 - .55, .5, 1.5); E.open(t0, .62, 1, FLING); E.stir(t0 + .2, 2.2); me.start(DX, 7.0, PI, t0 + .05);
      if (front) me.go(TO_FRONT, { clip: 'storm', to: PI, roll0: true, turnOut: .7 }); else { const m = me.go([[-1.58, 3.7], ...way({ x: -1.6, z: 3.5 }, TABLE)], { clip: 'storm', to: TABLE.yaw, roll0: true }); if (m.T > 5.2) me.pickUp(m, t0 + 2.6, t0 + 3.9, 'storm'); }
      const hit = me.do('slam', { fade: .22 }), hold = me.hold('slamHold', E.v(1.5, 2.3), { fade: .12 }), up = me.do('recover', { speed: 1.04 }), s = front ? -1 : 1, q = front ? FRONT : TABLE; E.stir(hit.hit, 3.2); E.puff(hit.hit, q.x, .765, q.z + s * .36, .5, .55); E.shut(t0 + 2.4, 1.7);
      E.shot(0, E.chance(.5) ? cam([.85, 1.10, .75], [.75, 1.12, .80], [-1.50, 1.12, 5], [-1.48, 1.14, 5], 30, 29) : cam([1.55, .46, 2.35], [1.45, .48, 2.30], [-1.45, 1.05, 5], [-1.40, 1.10, 4.8], 34), { from: t0 - .3, w: .85 });
      if (front) { E.shot(t0 + .75, on([.62, 1.16, -1.98], [.42, 1.20, -1.82], 37, 33, { dy: -.18 }), { from: hit.hit - 1.75, w: .9 }); E.shot(hit.hit - .22, on([1.02, 1.12, -1.72], [.92, 1.16, -1.66], 30, 26, { dy: -.14 }), { w: 1.15 }); E.shot(up.t0 - .1, on([.28, 1.34, -1.92], [.18, 1.42, -1.98], 31, 28), { w: 1 }); E.toAct({ see: .45 }); }
      else { E.shot(t0 + .75, on([1.55, 1.12, 2.15], [1.30, 1.16, 1.85], 40, 34, { dy: -.18 }), { from: hit.hit - 3, w: .7 }); E.shot(t0 + 2.6, on([.95, 1.16, 1.25], [.72, 1.12, 1.05], 34, 31, { dy: -.16 }), { from: hit.hit - 1.2, w: 1.2 }); E.shot(up.t0 - .1, on([-.72, 1.38, 1.05], [-.55, 1.42, .92], 29, 25), { w: 1 }); E.toAct(); }
      E.pre = 'close';
    },
    // Nobody comes in. A lamp comes on, and he has been there all along.
    waiting(E) { seatedInTheDark(E, 'sitDark', 'lookUp', { dark: E.v(2.5, 3.4), stay: E.v(.8, 1.4) }); },
    // In backwards, the door pressed shut; it takes him a while to be himself.
    shaken(E) {
      const { me } = E, t0 = E.v(.8, 1.2), x = -1.17; E.wheel(t0 - .8, .7); E.open(t0, .75, .62); E.stir(t0, .7); me.start(-1.42, 6.25, 0, t0 + .30); const back = me.go([[-1.34, 5.0], [x, 3.92]], { clip: 'backIn', to: 0, roll0: true, v: .95 });
      const t1 = back.t1 - .15; E.open(t1, 1.05, 0); E.wheel(t1 + 1.25, .9, -1.25); const c = me.clip('doorPress'), z = STEEL - (typeof c.wall === 'number' ? c.wall : .42); me.wait(t1 + .55); me.go([[x, z]], { clip: 'walk', v: .85, to: 0, fade: .3 }); me.hold('doorPress', E.v(1.0, 1.6), { fade: .45 }); const tie = me.do('loosenTie', { speed: 1.04 }), all = me.do('collect', { speed: 1.05 });
      E.light(0, [[0, .55], [all.t0, .55], [all.t1 + 1, 1]]); E.light(1, [[0, .55], [all.t0, .55], [all.t1 + 1, 1]]); E.light(4, [[0, 1.4]]);
      E.shot(0, cam([.62, 1.30, 1.70], [.50, 1.32, 1.95], [-1.45, 1.18, 5], [-1.35, 1.22, 4.7], 32, 30), { from: t0 + .35, w: 1 }); E.shot(t1 + .5, E.chance(.5) ? on([.30, 1.44, 4.30], [-.18, 1.50, 4.66], 36, 27) : on([-2.85, 1.44, 4.05], [-2.24, 1.50, 4.62], 36, 27), { from: tie.t0 - .8, w: 1.4 }); // in profile, one long take: forehead, steel, and the hand that goes to the knot
      E.shot(all.t0 - .1, on([1.15, 1.34, 2.35], [1.00, 1.36, 2.48], 34, 31, { dy: -.22 }), { w: .95 }); E.shot(all.t0 + (all.t1 - all.t0) * .59, on([-.72, 1.48, 2.35], [-.82, 1.50, 2.62], 30, 25), { w: .6 }); E.toAct({ see: .3, away: E.v(1.6, 1.9) }); E.pre = 'medium'; // small against the door; close only when he has turned
    },
  },

  elegant: {
    // Two go in first and look into every corner. When one of them nods, she comes.
    swept(E) {
      const { me } = E, t0 = .9, g = [E.cast('guard'), E.cast('guard')]; E.wheel(t0 - .8, .8); E.open(t0 - .1, 1.2, 1); E.stir(t0, 1);
      E.enter(g[0], t0 + .25, [[-1.3, 3.5], [.15, 2.80], [1.05, 2.62]], { clip: 'walkFast', to: 1.9, lane: .08 }); g[0].act(g[0].any('search', 'look'), 1.4, { speed: 1.2 }); E.enter(g[1], t0 + .95, [[-1.75, 3.5], [-2.62, 2.2], [-2.85, .55]], { clip: 'walkFast', to: -2.6, lane: -.06 }); g[1].act(g[1].any('search', 'look'), 1.6, { speed: 1.2 });
      const h = g[0]; h.go([[.55, 3.05]], { clip: 'walk', v: .95, to: Math.atan2(DX - .55, 5.2 - 3.05) }); const ok = h.act('nod', 1.0); h.hold(h.any('standGuard', 'stand')); E.enter(me, ok.t0 + .72, [[-1.60, 3.05]], { z: 5.9, to: PI - .35, v: me.pace('walk') * 1.08 }); const look = me.do('survey', { speed: 1.06 }); // the nod first, then she
      const p = g[1], K = p.clip('closeDoor'), q = K.spot, haste = 1.2; p.do('turnLeaveR', { speed: 1.15 }); p.go([[-2.95, 2.2], [q.x, q.z]], { clip: 'walk', to: q.yaw }); const past = me.passes(3.35, me.from, -1); if (p.t < past) p.hold('stand', past - p.t + .3); // out of his corner to the leaf; once she is past it he closes it behind her
      const c = p.do('closeDoor', { speed: haste }), shutAt = c.t0 + K.leaf[0] * (c.t1 - c.t0), D = K.leaf[1] / haste; E.open(shutAt, D, 0); E.wheel(shutAt + D - .1, 1.1, -1.25); p.hold(p.any('standGuard', 'stand')); E.post(h, 'r2'); E.post(p, 'l1');
      E.shot(0, cam([2.70, 1.50, -2.70], [2.35, 1.48, -2.55], [-1.2, 1.05, 3.6], [-.9, 1.05, 2.6], 44, 40), { from: t0 + .6, w: 1.2 }); E.shot(ok.t0 - 1.5, onto(h, 1.42, [-.72, 1.40, .95], [-.60, 1.42, 1.05], 30, 27), { from: ok.t0 - .35, w: .75 }); E.shot(ok.t0 + 1.15, on([.35, 1.36, 1.55], [-.10, 1.42, 1.60], 33, 27, { dy: -.12 }), { w: 1.15 }); E.shot((look.t0 + look.t1) / 2, on([-.95, 1.50, 1.38], [-1.02, 1.50, 1.48], 27, 22), { w: .95 }); E.toAct({ see: .45, away: E.v(1.6, 1.9) });
    },
    // She was there first, and she is in no hurry to show it.
    turned(E) {
      if ((E.who.acts[E.act] || []).some((i) => /^turnAway/.test(i.clip))) throw new Error('she turns her back in the act itself'); // not twice in one film
      const { me } = E, far = { x: E.v(-1.05, .95), z: -3.15, yaw: E.v(-.10, .25) }; me.start(far.x, far.z, far.yaw, 0); me.hold('backStill', E.v(4.2, 5.4), { fade: 0, at: .05 }); const t = me.do('turnBack', { fade: .5 }); me.hold('stand', .5);
      NIGHT(E); E.light(3, [[0, .20], [1.4, .20], [4.4, .85], [t.t1 + 2, 1]]); const near = far.x < 0 ? 0 : 1; E.light(near, [[0, .02], [2.2, .02], [t.t0 + .6, .55], [t.t1 + 1, 1]]); E.light(1 - near, [[0, .02], [t.t0, .02], [t.t1 + 1.4, 1]]); E.light(2, [[0, .02], [t.t0, .02], [t.t1 + 1, 1]]); E.light('air', [[0, .5], [t.t1 + 1, 1]]);
      E.shot(0, cam([1.35, 1.52, 2.85], [1.02, 1.46, 1.95], [far.x * .8, 1.22, far.z], [far.x, 1.24, far.z], 38, 30, ease), { from: t.t0 - 2.2, w: 1.1 }); const s = far.x < 0 ? 1 : -1; E.shot(t.t0 + .35, on([far.x + s * .95, 1.50, -1.55], [far.x + s * .78, 1.50, -1.62], 31, 26), { w: 1 }); E.toAct({ see: 1.3 }); E.pre = 'profile';
    },
    // An open door and nobody in it. Then she is in the frame, and waits until the room is hers.
    late(E) {
      const { me } = E, t0 = E.v(.9, 1.3), empty = E.v(1.5, 2.3); E.wheel(t0 - .85, .9); E.open(t0, 2.3, 1); E.stir(t0 + .6, .8); E.light('day', [[0, .05], [t0 + 1.8, .10]]);
      me.start(-.98, 7.5, PI, t0 + 1.4 + empty); me.go([[-1.30, 6.45], [DX, 5.42]], { to: PI, turnOut: 1.1, v: me.pace('walk') * .88 }); const wait = me.hold('threshold', E.v(2.3, 3.0), { fade: .6 }), step = me.do('stepIn'); const join = (me.clip('stepIn').join ?? .1);
      for (const i of [0, 1]) E.light(i, [[0, .42], [wait.t0, .42], [step.t1 + 1.5, 1]]); E.light(4, [[0, .35], [step.t1, 1]]);
      E.shot(0, cam([.52, 1.24, 1.15], [.18, 1.28, 1.75], [-1.50, 1.18, 5.3], [-1.52, 1.20, 5.3], 35, 32), { from: me.from - .6, w: 1.2 }); E.shot(wait.t0 + .9, on([-.78, 1.46, 2.85], [-.92, 1.48, 3.10], 30, 25), { from: step.t0 - 1.1, w: 1 }); E.shut(step.t1 + 1, 1.9); E.toAct({ at: join, fade: .25, see: 1.5 }); E.pre = 'profile';
    },
    // Fast and silent, a man behind her still explaining. One hand, and he has finished.
    cold(E) {
      const { me } = E, t0 = E.v(.8, 1.1), S = [-1.38, 1.98], man = E.cast(E.chance(.6) ? 'aide' : 'driver'), v = me.pace('glide'); E.wheel(t0 - .6, .55); E.open(t0, .8, 1, FLING); E.stir(t0, 1.6); me.start(DX, 7.0, PI, t0 + .12); me.go([[DX, 4.9], [-1.62, 3.5], S], { clip: 'glide', to: 2.25, roll0: true });
      const h = me.do('silence'), stop = h.hit + .12, pv = Math.min(v, man.pace('plead') * 1.12); // he is still walking and in the middle of a word when the hand goes up
      E.enter(man, Math.max(t0 + .62, stop - 3.89 / pv), [[-1.62, 3.9], [-1.70, 3.12]], { clip: 'plead', v: pv, lane: .08, to: Math.atan2(S[0] + 1.70, S[1] - 3.12), roll1: true }); if (stop > man.t + .05) man.hold(man.any('pleadStand', 'stand'), stop - man.t); man.act('stopDead', .8, { fade: .14 });
      man.go([[-1.60, 4.2], [DX, 5.1], [DX, 7.2]], { clip: 'backOut', v: man.pace('backOut') * 1.2, roll1: true, fade: .4 }); man.gone = man.t;
      E.shut(h.t1, 1.4); E.shot(0, cam([1.75, 1.30, 3.05], [1.35, 1.34, 2.60], [-1.45, 1.18, 4.9], [-1.40, 1.26, 2.6], 38, 34), { from: t0 + .3, w: 1 }); E.shot(h.t0 + .05, on([.52, 1.46, 1.02], [.34, 1.47, 1.12], 30, 27, { dy: -.10, to: [-1.70, 1.42, 3.12], wide: .22 }), { w: 1.05 }); E.shot(h.hit + .85, E.chance(.5) ? onto(man, 1.36, [.55, 1.40, 2.10], [.45, 1.42, 2.20], 34, 32, .3) : on([-.10, 1.42, .55], [-.22, 1.44, .70], 30, 26), { w: .8 }); E.toAct({ see: 1.2, clip: 'glide' }); E.pre = 'close';
    },
  },

  heavy: {
    // Four rough men, and the room is full. One look along the walls; the chin does the rest.
    crew(E) {
      const { me } = E, t0 = E.v(.9, 1.2), S = [.10, 2.25], stay = Math.floor(E.v(1, 3.999)), v = E.v(1.26, 1.38); E.wheel(t0 - .8, .7); E.open(t0 - .1, 1.25, 1, SHOVE); E.stir(t0 + .1, 1.7); const men = [0, 1, 2, 3].map(() => E.cast('thug')), spot = ['r3', 'l1', 'r2', 'r1'], at = [t0 + .15, t0 + .75, t0 + 2.75, t0 + 3.35];
      men.forEach((p, i) => { const q = POST[spot[i]], L = spot[i][0] === 'l'; E.enter(p, at[i], L ? [[-1.68, 3.62], [-2.42, 3.40], q] : [[-1.42, 3.95 - i * .08], [-.70, 3.72], q], { lane: L ? -.12 : .12, to: PI + (L ? .35 : -.25), v: v - i * .02 }); /* nobody catches up with the one in front */ p.hold(p.any('loiter', 'stand'), 0, { at: E.r() }); });
      // In a hook through the middle of the room and round to face them: one wall, the other wall, then the chin toward the door.
      me.start(DX, 7.0, PI, t0 + 1.45); me.go([[DX, 4.9], [-1.60, 3.6], [-1.25, 2.55], [-.55, 2.0], S], { clip: 'swagger', to: .10, roll0: true, v: 1.2, turnOut: 1.2 }); const j = me.do('headJerk', { speed: 1.05 }); E.light('day', [[0, .07]]); men.slice().reverse().forEach((p, i) => { if (i < 4 - stay) E.leave(p, Math.max(p.t, j.hit + .35 + i * .7)); }); E.shut(j.t1, 1.6);
      E.shot(0, E.chance(.5) ? cam([2.65, 1.36, 2.55], [2.20, 1.40, 1.95], [-1.3, 1.15, 4.7], [-1.0, 1.18, 3.7], 45, 43) : cam([.95, 1.48, -2.10], [.80, 1.46, -1.80], [-1.35, 1.12, 4.6], [-1.0, 1.14, 3.6], 41, 40), { from: t0 + 1.1, w: 1.2 }); E.shot(j.t0 - .1, on([.58, 1.40, 4.02], [.42, 1.43, 3.86], 32, 27, { dy: -.10 }), { from: j.hit - 1.2, w: 1 }); E.shot(j.hit + .25, cam([-.55, 1.40, .75], [-.42, 1.38, .70], [-1.05, 1.22, 4.6], [-1.00, 1.22, 4.6], 43, 42), { w: 1 }); E.toAct({ see: 1.0, away: E.v(1.6, 1.9) }); // his face, then past his shoulder: who goes and who stays
    },
    // Somebody got him, and he will not be helped.
    hurt(E) {
      const { me } = E, t0 = E.v(.9, 1.2), man = E.cast(E.chance(.5) ? 'helper' : 'thug'); E.wheel(t0 - .85, .8); E.open(t0, 1.35, 1, SHOVE); E.stir(t0 + .2, 1.1); me.start(-1.79, 6.0, PI, t0 + .55); const v = me.pace('limp') * 1.12, m = me.go([[-1.79, 4.9], [-1.72, 3.55]], { clip: 'limp', v, roll0: true, to: PI });
      man.follow(me, () => [-.54, -.08, .08], { clip: man.any('support', 'walk'), t0: t0 + .55, t1: m.t1 }); man.slack = 0; const off = me.do('pushOff', { fade: .4 }), t1 = off.hit - .05; man.hold(man.any('supportStand', 'stand'), Math.max(.05, t1 - man.t), { fade: .3 }); if (man.has('shovedAside')) man.act('shovedAside', 1.2, { fade: .12 }); man.hold('stand', E.v(.7, 1.2));
      if (E.chance(.65)) { E.leave(man, man.t); E.shut(man.t - 1, 1.6); } else { man.go([[-.75, 4.0], POST.r1], { to: PI - .3 }); man.hold(man.any(man.who.idle, 'stand')); E.shut(man.t - 1.5, 1.6); }
      const w = me.go(way(me, TABLE), { clip: 'limp', v, to: 0 }), a = w.t0 + 1.25, land = a + 1.75; me.pickUp(w, a, land, 'limp'); me.hold('propTable', E.v(1.3, 1.8), { fade: .6 }); const up = me.do('forceUp', { speed: 1.03 }); E.stir(land + .1, 1.2);
      E.shot(0, cam([.10, 1.18, .95], [-.12, 1.26, 1.15], [-1.55, 1.16, 5], [-1.62, 1.22, 3.9], 35, 31), { from: me.from + .5, w: 1 }); E.shot(off.t0 + .02, on([-.72, 1.40, 1.62], [-.86, 1.42, 1.72], 33, 30, { dy: -.16 }), { w: .95 }); E.shot(a, on([-.95, 1.10, 1.15], [-.72, 1.08, 1.02], 36, 31, { dy: -.20 }), { from: a + .55, w: 1 }); E.shot(up.t0 + .36, on([.62, 1.28, .72], [.50, 1.36, .80], 30, 25), { w: .9 }); E.toAct(); E.pre = 'close';
    },
    // What he brought weighs more than he does.
    load(E) {
      if (E.kind === 'hologram' && E.slot === 0) throw new Error('its place on the table is taken'); const { me } = E, t0 = E.v(.9, 1.2), c = me.clip('drop'), L = me.clip('carry').load || c.load || {}, off = L.fromHands || [0, .15, .075], set = L.table || [0, .89, .47]; E.wheel(t0 - .85, .8); E.open(t0, 1.3, 1, SHOVE); E.stir(t0 + .2, 1);
      me.start(DX, 6.1, PI, t0 + .75); const w = me.go(TO_FRONT, { clip: 'carry', to: PI, roll0: true, v: me.pace('carry') * 1.12 }), a = w.t0 + E.v(2.7, 3.2); me.pickUp(w, a, a + E.v(2.1, 2.5), 'carry'); const d = me.do('drop', { fade: .35 }), free = d.t0 + (c.free ?? .41) * c.dur, s = me.do('rollShoulders', { speed: 1.04 }); E.stir(d.hit, 4.2); E.puff(d.hit, FRONT.x, .765, FRONT.z - set[2], .5, 1);
      const X = FRONT.x - set[0], Z = FRONT.z - set[2], g = [new THREE.Matrix4(), new THREE.Matrix4()], P = V(), Q = new THREE.Quaternion(), U = V().set(0, 1, 0), one = V().set(1, 1, 1), last = V();
      E.prop('case', 0, (t, mesh) => {
        const A = me.actor; if (!A || t < me.from) return false; let yaw = A.yaw; if (t < free && A.grip(HELD[0], g[0]) && A.grip(HELD[1], g[1])) { const p = g[0].elements, q = g[1].elements, sn = Math.sin(yaw), cs = Math.cos(yaw); P.set((p[12] + q[12]) / 2 + off[0] * cs + off[2] * sn, (p[13] + q[13]) / 2 + off[1], (p[14] + q[14]) / 2 - off[0] * sn + off[2] * cs); last.copy(P); }
        else { const k = clamp((t - free) / Math.max(.03, d.hit - free)), e = k * k; if (!last.y) last.set(X, set[1], Z); P.set(lerp(last.x, X, e), lerp(last.y, set[1], e), lerp(last.z, Z, e)); yaw = PI; } mesh.matrix.compose(P, Q.setFromAxisAngle(U, yaw), one); return true;
      });
      E.shut(t0 + 3, 1.7); E.shot(0, E.chance(.5) ? cam([1.05, .40, 2.30], [.85, .56, 2.15], [-1.45, 1.00, 5], [-1.35, 1.06, 3.6], 36, 33) : cam([.35, 1.32, .85], [.55, 1.30, .70], [-1.50, 1.12, 5], [-1.35, 1.12, 3.4], 34, 35), { from: me.from + .5, w: 1 }); E.shot(a, on([.98, 1.14, -1.78], [.80, 1.16, -1.70], 36, 32, { dy: -.24 }), { from: d.hit - 1.15, w: 1.15 }); E.shot(d.hit + .85, on([.30, 1.36, -1.95], [.20, 1.40, -1.88], 30, 26, { dy: -.10 }), { w: .8 }); E.toAct({ see: .45, away: E.v(1.6, 1.9) }); void s;
    },
    // All those stairs. He will be with us in a moment.
    winded(E) {
      const { me } = E, t0 = E.v(.9, 1.2); E.wheel(t0 - .85, .9); E.open(t0, 1.7, 1); E.stir(t0 + .3, .9); me.start(DX, 6.7, PI, t0 + 1.0); me.go([[DX, 4.9], [-1.42, 3.55]], { to: 2.62, roll0: true, v: me.pace('walk') * 1.05 }); const w = me.hold('winded', E.v(1.2, 2.1), { fade: .7 }), f = me.do('oneMoment', { speed: 1.03, fade: .3 }), up = me.do('wipeFace', { speed: 1.04 }); E.shut(up.t1 + .3, 1.6);
      E.shot(0, cam([.30, .74, 1.30], [.12, .80, 1.55], [-1.48, 1.02, 5], [-1.42, .92, 3.7], 35, 32), { from: w.t0 - 1.35, w: 1.15 }); E.shot(f.t0 + .1, on([-.42, .96, 2.02], [-.50, 1.00, 2.10], 33, 29, { dy: -.04 }), { w: 1 }); E.shot(up.t0 + .77, on([.10, 1.40, 1.85], [-.05, 1.44, 1.95], 30, 26), { w: .9 }); void w; E.toAct({ see: 1.3 }); E.pre = 'medium';
    },
  },

  tough: {
    // The door was never going to stop her. Left corner, right corner, and through.
    burst(E) {
      const { me } = E, k0 = me.clip('kickIn'), foot = Array.isArray(k0.foot) ? k0.foot[2] : .93; me.start(-1.51, 5.29 + foot, PI, .1); me.hold('stand', E.v(.9, 1.5), { fade: 0 }); const k = me.do('kickIn', { fade: .3 }); E.open(k.hit, .58, 1, FLING); E.wheel(k.hit, .5, .4); E.stir(k.hit, 3); E.puff(k.hit, -1.5, 1.15, 5.0, .8, .6);
      me.go([[DX, 4.62]], { clip: 'stalk', to: PI, fade: .25 }); const c = me.do('corners', { fade: .25 }); E.shut(c.t1 + 1, 1.8);
      E.shot(0, E.chance(.5) ? cam([.38, 1.22, 1.55], [.30, 1.22, 1.70], [-1.53, 1.12, 5], [-1.53, 1.13, 5], 31, 30) : cam([-1.12, .62, 1.35], [-1.12, .64, 1.45], [-1.54, 1.08, 5], [-1.54, 1.10, 5], 37, 36), { from: k.hit - .9, w: 1 }); E.shot(c.t0 - .15, on([-1.02, 1.46, 2.72], [-1.06, 1.47, 2.84], 29, 26, { dy: -.06 }), { w: 1.1 }); E.shot(c.t1 - .1, on([1.75, 1.18, 1.75], [1.35, 1.26, 1.45], 40, 34), { w: .8 }); E.toAct({ clip: 'stalk', see: 1.35, fade: .25 }); E.pre = 'low';
    },
    // As far as the open door, and down it. She gives herself a few breaths, no more.
    wounded(E) {
      const { me } = E, t0 = E.v(.7, 1.0), W = me.clip('wallWalk').wall, d = Array.isArray(W) ? W[1] : .46, a = HINGE.swing, nx = Math.sin(a), nz = Math.cos(a), s = .66, q = [HINGE.x + Math.cos(a) * s + nx * (.075 + d), HINGE.z - Math.sin(a) * s + nz * (.075 + d)], yaw = PI + (a - PI / 2);
      E.wheel(t0 - .65, .9); E.open(t0, 1.7, 1); E.stir(t0 + .6, .7); E.light('day', [[0, .05], [t0 + 2, .085]]); me.start(-1.90, 6.85, PI, t0 + .5); me.go([[-1.88, 5.9], [-1.78, 5.25], q], { clip: 'wallWalk', to: yaw, roll0: true, v: me.pace('wallWalk') * 1.12, turnOut: 1.2 });
      const dn = me.do('slideDown', { speed: 1.05, fade: .4 }); me.hold('downSit', E.v(1.1, 1.9), { fade: .15 }); const up = me.do('pushUp', { speed: 1.06, fade: .2 }); me.t -= .4; E.shut(up.t1 + .5, 1.8); for (const i of [0, 1]) E.light(i, [[0, .7], [up.t0, .7], [up.t1 + 1, 1]]); E.light(4, [[0, 1.4]]);
      E.shot(0, cam([.62, 1.30, 2.55], [.40, 1.24, 2.90], [-1.62, 1.20, 5.2], [-1.72, 1.16, 4.7], 37, 32), { from: me.from + 1.3, w: 1 }); E.shot(dn.t0 + (dn.t1 - dn.t0) * .43, on([.10, .74, 3.55], [-.10, .66, 3.72], 37, 33, { dy: -.10 }), { w: 1 }); E.shot(up.t0 + .72, E.chance(.5) ? on([-.60, 1.05, 2.75], [-.70, 1.34, 2.62], 33, 29) : on([.05, 1.30, 3.30], [-.15, 1.40, 3.05], 33, 29), { w: 1.05 }); E.toAct({ jump: true }); E.pre = 'close';
    },
    // She has brought somebody. He is passed on, and her hands are clean again.
    brawl(E) {
      const { me } = E, t0 = E.v(.8, 1.1), man = E.cast('captive'), guard = E.cast('guard'), S = [-1.48, 3.18], yaw = 1.82, grip = Array.isArray(me.clip('drive').hand) ? me.clip('drive').hand[2] + .12 : .72, v = me.pace('drive');
      guard.start(...POST.r4, PI + .5, 0); guard.hold(guard.any('standGuard', 'stand'), 0, { fade: 0, at: .3 }); E.wheel(t0 - .65, .6); E.open(t0, .72, 1, FLING); E.stir(t0 + .1, 2); me.start(DX, 7.1, PI, t0 + .08); const m = me.go([[DX, 4.9], [-1.62, 3.95], S], { clip: 'drive', to: yaw, roll0: true, turnOut: 1.0 });
      const off = me.do('sendOff', { fade: .25 }), pulled = off.t0 + .26, let_ = off.hit - .02, reach = [[off.t0, 0], [pulled, -.13], [let_, .10]]; // drawn in, then thrown out: he hangs on her fists until they open
      man.follow(me, (w, u) => [.05 * Math.sin(u * 5.1), grip + .03 * Math.sin(u * 7.3) + value(reach, u), .10 * Math.sin(u * 3.7)], { clip: 'struggle', t0: t0 + .08, t1: let_ }); man.go([[.10, 2.84], [.95, 2.78]], { clip: 'stumble', roll0: true, roll1: true, fade: .12 }); man.go([[1.95, 2.72], [2.38, 3.28]], { clip: 'walk', to: .35, roll0: true }); man.hold('stand'); guard.wait(off.hit + .5); guard.go([[2.62, 3.98]], { clip: 'walk', to: -2.8 }); /* round the bucket, not through it */ guard.hold(guard.any('standGuard', 'stand'));
      const w = me.do('wipeHands'); E.shut(t0 + 3.2, 1.6); E.post(man, 'r3');
      E.shot(0, E.chance(.5) ? cam([.35, 1.28, .85], [.10, 1.30, 1.25], [-1.50, 1.22, 5], [-1.45, 1.22, 3.8], 34, 31) : cam([-.55, .82, 1.45], [-.42, .92, 1.35], [-1.52, 1.18, 5], [-1.35, 1.24, 3.6], 38, 35), { from: me.from + .45, w: 1 }); E.shot(off.hit - .2, on([.38, 1.34, 1.05], [.20, 1.40, 1.25], 37, 30, { dy: -.14 }), { w: 1 }); E.shot(off.hit + 1.3, onto(man, 1.24, [-2.55, 1.52, 2.62], [-2.48, 1.50, 2.66], 37, 34), { w: .7 }); /* past her, to where he ends up */ E.shot(w.t0 + .98, on([-.25, 1.40, 2.45], [-.36, 1.42, 2.52], 32, 28, { dy: -.18 }), { w: .9 }); E.toAct({ see: 1.2 }); E.pre = 'medium';
    },
    // Through a gap no wider than she is. The door is shut before anybody has seen it open.
    shadow(E) {
      const { me } = E, t0 = E.v(1.3, 1.9), z = STEEL - (typeof me.clip('listen').door === 'number' ? me.clip('listen').door : .34), x = -1.08; E.wheel(t0 - .9, 1.2, .8); E.open(t0, 1.0, .46); E.stir(t0 + .3, .5); for (const i of [0, 1]) E.light(i, [[0, .5], [t0 + 9, .5], [t0 + 12, 1]]);
      me.start(-1.25, 6.35, PI, t0 + .45); const v = me.pace('prowl') * 1.15, m = me.go([[-1.25, 5.2], [-1.00, 4.52], [-.86, 3.88]], { clip: 'prowl', to: 0, roll0: true, v, turnOut: 1.1 }); E.open(m.t1 - .55, 1.35, 0); E.wheel(m.t1 + 1.0, 1.1, -.8); me.go([[x, z]], { clip: 'prowl', to: 0, v, fade: .4 });
      me.hold('listen', E.v(1.3, 2.0), { fade: .45 }); const h = me.do('hushRoom', { fade: .25 }); me.hold('listen', E.v(.4, .9), { fade: .2 }); const e = me.do('easeOff', { fade: .25 });
      E.shot(0, cam([-.55, 1.22, 1.75], [-.40, 1.26, 2.05], [-1.42, 1.18, 5], [-1.30, 1.20, 4.7], 35, 32), { from: t0 + .3, w: 1 }); E.shot(m.t1 + .5, E.chance(.5) ? on([.32, 1.42, 4.05], [.18, 1.44, 4.12], 33, 28, { dy: -.10 }) : on([.10, 1.50, 3.30], [-.02, 1.50, 3.42], 33, 28, { dy: -.12 }), { from: h.t0 - .5, w: 1.25 }); E.shot(h.t1 + .1, on([-.42, 1.40, 2.85], [-.50, 1.42, 2.98], 31, 28, { dy: -.10 }), { w: .85 }); void e; E.toAct({ jump: true }); E.pre = 'listen';
    },
  },

  nerd: {
    // Late, running, and the floor is smoother than he thought.
    lateRun(E) {
      const { me } = E, t0 = E.v(.8, 1.1), arms = Array.isArray(me.clip('runPapers').hand) ? me.clip('runPapers').hand : [0, 1.12, .26]; E.wheel(t0 - .6, .55); E.open(t0, .7, 1, FLING); E.stir(t0 + .1, 1.8); me.start(DX, 7.6, PI, t0 + .1); me.go(TO_FRONT, { clip: 'runPapers', to: PI, roll0: true, roll1: true, turnOut: .5 });
      const s = me.do('skid', { fade: .16 }), hit = s.hit; me.hold('gather', E.v(1.7, 2.5), { fade: .2 }); const g = me.do('giveUp', { fade: .25 }); E.shut(t0 + 2.2, 1.5); const A = V(), B2 = V();
      E.prop('stack', 0, (t, mesh) => { if (t < me.from || t > hit || !me.actor) return false; const b = me.actor, sn = Math.sin(b.yaw), cs = Math.cos(b.yaw); b.bone(HELD[0], A, .5); b.bone(HELD[1], B2, .5); mesh.matrix.makeRotationFromEuler(new THREE.Euler(-.16, b.yaw, .05, 'YXZ')).setPosition(b.pos.x + arms[2] * sn, (A.y + B2.y) / 2 + .03, b.pos.z + arms[2] * cs); return true; });
      const n = E.B.low ? 9 : 13, land = [[-.36, -.22, 1], [.03, -.31, 1], [.42, -.42, 1], [-.44, -.52, 1], [.14, -.62, 1], [-.60, .12, 0], [-.50, .37, 0], [.42, .30, 0], [.32, .88, 0], [-.24, 1.04, 0], [-1.36, .98, 0], [.15, -.30, 0], [.70, 1.25, 0]];
      land.forEach(([lx, lz, up], i) => { // every number is drawn for all of them, so that a slower machine still sees the same film
        const X = lx + E.v(-.05, .05), Z = lz + E.v(-.04, .04), Y = (up ? .7625 : .003) + i * .0011, T = (up ? .62 : 1.0) + E.v(0, .55), y1 = E.v(-1.4, 1.4), rx = E.v(-3.4, 3.4), rz = E.v(-2.6, 2.6), y0 = 1.02 + i * .012, start = hit + i * .013, P = V(), Q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), one = V().set(1, 1, 1), w = E.v(5, 8), x0 = FRONT.x + E.v(-.08, .08), z0 = FRONT.z - .30, lift = E.v(.10, .34);
        if (i < n) E.prop('sheet', i, (t, mesh) => { const k = clamp((t - start) / T); if (t < start) return false; const h = 1 - (1 - k) ** 1.8, f = (1 - k) ** .8, sway = Math.sin(k * w) * .07 * Math.sin(PI * k); P.set(lerp(x0, X, h) + sway, lerp(y0, Y, k ** 1.7) + lift * Math.sin(PI * Math.min(1, k * 1.25)) * (k < .8 ? 1 : 0), lerp(z0, Z, h) + sway * .6); e.set(rx * f * Math.min(1, k * 6 + .2) * (1 - k), y1 * h, rz * f * (1 - k)); mesh.matrix.compose(P, Q.setFromEuler(e), one); return true; });
      });
      E.shot(0, cam([.72, 1.18, -1.90], [.55, 1.16, -1.78], [-1.35, 1.16, 4.6], [-.45, 1.06, 1.2], 39, 41), { from: s.t0 - 1.3, w: 1 }); E.shot(s.t0 + (s.t1 - s.t0) * .36, E.chance(.5) ? on([1.35, 1.34, 1.72], [1.15, 1.10, 1.70], 38, 34, { dy: -.22 }) : on([.40, 1.05, 2.05], [.32, .84, 1.86], 38, 34, { dy: -.20 }), { w: 1.25 }); E.shot(g.t0 + .36, on([.52, 1.04, -1.70], [.38, 1.38, -1.80], 34, 28), { w: 1 }); E.toAct({ see: .45 }); E.pre = 'medium';
    },
    // Two men bring him. His feet are somewhere underneath.
    delivered(E) {
      const { me } = E, t0 = E.v(.9, 1.2), g = [E.cast('guard'), E.cast('guard')], S = [-1.46, 2.42]; E.wheel(t0 - .85, .8); E.open(t0 - .1, 1.15, 1, SHOVE); E.stir(t0 + .1, 1.4); me.start(DX, 6.9, PI, t0 + .35); const m = me.go([[DX, 4.9], [-1.62, 3.7], S], { clip: 'marched', to: 2.35, roll0: true, turnOut: 1.3, v: Math.min(1.45, me.pace('marched')) });
      const H = me.clip('marched').hold, h = Array.isArray(H) ? H[0] : .25; g.forEach((p, i) => { const s = i ? -1 : 1; p.follow(me, (w) => { const k = ss(5.35, 4.1, w.z); return [s * lerp(h + .07, h + .225, k), lerp(-.34, -.04, k), s * -.08]; }, { clip: i ? 'march' : 'marchRight', t0: t0 + .35, t1: m.t1 }); p.slack = .3; }); // narrow through the door; their hands open while he takes his last step
      const off = me.do('letGo', { fade: .2 }), st = me.do('straighten'), go = E.chance(.5); g.forEach((p, i) => { p.hold('stand', 1.1 + i * .3, { fade: .28, at: E.r() }); if (go) E.leave(p, p.t + (i ? 0 : .85), { via: i ? [] : [[-2.20, 2.90]] }); else { p.go(i ? [[-1.05, 3.9], POST.r1] : [[-2.55, 3.45], POST.l1], { clip: 'walk', to: PI + (i ? -.2 : .3) }); p.hold(p.any('standGuard', 'stand')); } }); E.shut(off.t1 + .5, 1.6);
      E.shot(0, E.chance(.5) ? cam([.85, .62, 1.25], [.72, .98, 1.05], [-1.50, 1.05, 5], [-1.42, 1.18, 3.0], 38, 36, ease) : cam([2.10, 1.34, 2.75], [1.70, 1.36, 2.30], [-1.50, 1.18, 4.9], [-1.42, 1.18, 3.0], 38, 35), { from: me.from + .6, w: 1.1 }); E.shot(off.t0 - .05, on([.42, 1.36, 1.12], [.18, 1.38, 1.22], 36, 30, { dy: -.18 }), { w: 1.05 }); E.shot(st.t0 + .97, on([-.42, 1.42, 1.50], [-.52, 1.44, 1.58], 30, 26, { dy: -.10 }), { w: .9 }); E.toAct({ see: 1.3 }); E.pre = 'close';
    },
    // He has been here for an hour, under the table, behind the one cable that is not where it should be.
    under(E) {
      const { me } = E; me.start(TABLE.x, TABLE.z, TABLE.yaw, 0); me.hold('underTable', E.v(3.0, 4.2), { fade: 0, at: E.r() }); const u = me.do('comeUp', { fade: .35 }); E.stir(u.hit, 1.3); E.puff(u.hit, TABLE.x, .74, -1.14, .35, -.25); me.hold('stand', .35);
      E.light(0, [[0, .75], [u.t1, 1]]); E.light(1, [[0, .75], [u.t1, 1]]); E.light('air', [[0, .8], [u.t1, 1]]); E.prop('cable', 0, (t, mesh) => { mesh.matrix.identity(); return true; }); E.prop('loop', 0, (t, mesh) => { mesh.matrix.identity(); return t < u.t0 + .42; }); E.prop('slack', 0, (t, mesh) => { mesh.matrix.identity(); return t >= u.t0 + .42; });
      E.shot(0, E.chance(.5) ? cam([.35, .52, 2.05], [.12, .50, 1.50], [-.05, .46, -1.0], [-.06, .42, -1.05], 38, 33, ease) : cam([-.42, .46, 1.75], [-.26, .46, 1.42], [-.05, .44, -1.0], [-.06, .40, -1.05], 38, 33, ease), { from: u.hit - 1.6, w: 1.1 }); E.shot(u.hit + .55, on([.95, 1.02, .78], [.72, 1.16, .70], 36, 30, { dy: -.08 }), { w: .95 }); E.shot(u.t0 + (u.t1 - u.t0) * .69, on([-.55, 1.34, .95], [-.42, 1.40, .85], 31, 27), { w: .9 }); E.toAct({ see: 1.2 }); E.pre = 'medium';
    },
    // Backwards out of the corridor. The door is shut. It is probably shut.
    tripleCheck(E) {
      const { me } = E, t0 = E.v(.8, 1.1), back = me.any('scurryBack', 'scurry'), c = me.clip('tryDoor'), z = STEEL - (typeof c.door === 'number' ? c.door : .42), v = me.pace('scurry'); if (back !== 'scurryBack') throw new Error('no way of walking backwards'); E.wheel(t0 - .75, .7); E.open(t0, .85, .70); E.stir(t0 + .1, .8); me.start(-1.42, 6.05, 0, t0 + .35); me.go([[-1.36, 5.0], [-1.30, 3.86]], { clip: back, to: 0, roll0: true, v: .98 });
      const p = me.hold('backPeek', E.v(.8, 1.3), { fade: .3 }); E.open(p.t1 - .15, 1.0, 0); me.wait(p.t1 + .5); me.go([[DX, z]], { clip: 'scurry', to: 0, v: v * .75 }); const turnW = (q, d) => { E.wheel(q.hit - .16, .16, d); E.wheel(q.hit + .10, .30, -d); }; const a = me.do('tryDoor', { speed: 1.08 }); E.wheel(a.t0 - .2, .5, -1.25); turnW(a, -.06);
      const w = me.go([[-1.30, 3.9], [-1.02, 3.10]], { clip: 'scurry', to: PI - .5, v: v * .92, fade: .25 }); me.go([[-1.22, 3.9], [DX, z]], { clip: 'scurry', to: 0, v: v * .95, fade: .2 }); const b = me.do('tryDoor', { speed: 1.2 }); turnW(b, -.05);
      E.shot(0, cam([.42, 1.30, 1.95], [.30, 1.32, 2.15], [-1.45, 1.18, 5], [-1.36, 1.18, 4.3], 34, 32), { from: t0 + .5, w: 1 }); E.shot(a.t0 - .35, on([-.30, 1.40, 4.30], [-.40, 1.42, 4.40], 39, 35, { dy: -.18 }), { from: a.t0, w: 1 }); E.shot(w.t0 + .15, on([.55, 1.36, 1.05], [.38, 1.38, 1.35], 32, 29, { dy: -.10 }), { w: .8 }); E.shot(b.t0 + .35, on([-2.74, 1.36, 4.22], [-2.66, 1.38, 4.32], 37, 33, { dy: -.16 }), { w: .85 }); E.toAct({ jump: true }); E.pre = 'listen';
    },
  },

  elder: {
    // Six men, two by two, and nobody speaks. Then the reason for them.
    court(E) {
      const { me } = E, t0 = E.v(.8, 1.1), L = [[-3.24, 1.95], [-3.05, 2.72], [-2.84, 3.48]], R = [[-.98, 1.95], [-.74, 2.72], [-.48, 3.48]], men = [], kinds = ['guard', 'driver', 'guard', 'thug', 'guard', 'driver']; E.wheel(t0 - .75, .8); E.open(t0 - .1, 1.6, 1); E.stir(t0 + .1, 1.2); const line = (p) => (p.has('lineUp') && !p.clip('lineUp').once ? 'lineUp' : p.any('standGuard', 'stand'));
      for (let i = 0; i < 6; i++) { const s = i % 2, n = i >> 1, q = s ? R[n] : L[n], p = E.cast(kinds[(i + Math.floor(E.r() * 2) * 2) % 6]); E.enter(p, t0 + .30 + n * .82 + s * .10, s ? [[-1.30, 3.95], q] : [[-1.74, 3.72], [-2.42, 3.30], q], { lane: s ? .27 : -.27, to: s ? -PI / 2 : PI / 2, v: E.v(1.30, 1.42) }); p.hold(line(p), 0, { at: E.r(), fade: .5 }); men.push(p); }
      me.start(DX, 6.6, PI, t0 + 2.7); me.go([[DX, 4.9], [-1.66, 3.7], [-1.86, 2.72]], { to: PI + .12, roll0: true, v: me.pace('walk') * 1.18 }); const n = me.do('acknowledge', { speed: 1.04 });
      const last = men[4], K = last.clip('closeDoor'), q = K.spot, haste = 1.2; last.wait(me.passes(3.35, me.from, -1)); last.go([[q.x, q.z]], { clip: 'walk', to: q.yaw, v: .55 }); const c = last.do('closeDoor', { speed: haste }), shutAt = c.t0 + K.leaf[0] * (c.t1 - c.t0), D = K.leaf[1] / haste; // the leaf goes with his hands
      E.open(shutAt, D, 0); E.wheel(shutAt + D - .1, 1.1, -1.25); last.go([[-2.62, 4.20], POST.l1], { clip: 'walk', to: PI, v: 1.0 }); last.hold(last.any('standGuard', 'stand')); ['l2', 'r3', 'r4', 'r2', '', 'r1'].forEach((k, i) => { if (k) E.post(men[i], k); });
      E.shot(0, E.chance(.5) ? cam([.95, 1.62, -2.35], [.45, 1.55, -1.75], [-1.65, 1.05, 4.6], [-1.75, 1.10, 3.6], 42, 39, ease) : cam([-1.95, 1.30, .72], [-1.95, 1.34, .52], [-1.72, 1.22, 5], [-1.78, 1.22, 4.4], 47, 45), { from: t0 + 1.5, w: 1.2 }); E.shot(me.from + 2.2, on([-1.35, 1.36, .80], [-1.55, 1.42, .95], 35, 29, { dy: -.16 }), { w: 1.05 }); E.shot(n.t0 + (n.t1 - n.t0) * .60, cam([.55, 1.50, .85], [.30, 1.50, .70], [-2.05, 1.18, 3.0], [-2.15, 1.18, 2.8], 43, 41), { w: .9 }); E.toAct({ see: .5, away: E.v(1.6, 1.9) }); E.pre = 'wide';
    },
    // On somebody's arm as far as the table. From there he stands by himself. Behind the table there is no room for two abreast: there the helper drops back.
    arm(E) {
      const { me } = E, t0 = E.v(.8, 1.1), man = E.cast(E.chance(.6) ? 'helper' : 'driver'), c = me.clip('patHand'), S = -1; E.wheel(t0 - .7, .9); E.open(t0, 1.7, 1); E.stir(t0 + .3, .8); me.start(-1.72, 5.95, PI, t0 + .8); const v = me.pace('onArm') * 1.2, w = me.go([[-1.72, 4.9], ...way({ x: -1.7, z: 4 }, TABLE)], { clip: 'onArm', to: 0, roll0: true, v }), a = w.t0 + E.v(3.4, 4.0), land = a + E.v(2.4, 2.9); me.pickUp(w, a, land, 'onArm');
      const p = me.do('patHand', { fade: .4 }), after = p.t0 + ((c.taps ? c.taps[1] : c.hit ?? .4) + .10) * c.dur; man.follow(me, (q) => { const y = Math.abs(turn(0, q.yaw)), k = ss(.25, 1.1, y) * ss(2.6, 2.1, y) * ss(-.6, -1.2, q.z); return [S * lerp(lerp(.50, .56, ss(5.3, 4.3, q.z)), .20, k), lerp(-.06, -.50, k), S * -.06]; }, { clip: man.any('support', 'walk'), t0: t0 + .8, t1: p.t0 }); man.slack = 0; man.hold(man.any('supportStand', 'stand'), after - p.t0, { fade: .35 }); man.act(man.any('withdraw', 'stand'), .5, { fade: .25 }); man.go([[-1.50, -2.02], [-2.52, -1.30], [-2.62, .40], [-2.20, 2.2], [-1.18, 3.75], POST.r1], { clip: 'walk', to: PI - .2, turnIn: 1.1 }); man.hold(man.any('standGuard', 'stand'));
      E.shut(t0 + 2.6, 1.9); E.shot(0, E.chance(.5) ? cam([.55, 1.32, 1.15], [.20, 1.34, 1.55], [-1.60, 1.12, 5], [-1.70, 1.14, 4.1], 35, 31) : cam([-.35, .58, 1.55], [-.55, .74, 1.65], [-1.62, .98, 5], [-1.72, 1.10, 4.1], 38, 34), { from: me.from + .8, w: 1 }); E.shot(a, on([.95, 1.22, 1.15], [.72, 1.26, .98], 36, 30, { dy: -.20 }), { from: land - 1.2, w: .85 }); E.shot(p.hit - .30, cam([.42, 1.24, .28], [.36, 1.24, .20], [-.20, 1.10, -1.36], [-.18, 1.13, -1.37], 29, 26), { w: 1 }); E.shot(after + .45, on([.62, 1.38, .85], [.50, 1.40, .74], 32, 27), { w: .8 }); E.toAct(); E.pre = 'medium';
    },
    // An old man asleep in a chair. Then one eye.
    asleep(E) { seatedInTheDark(E, 'asleep', 'wake', { dark: E.v(2.7, 3.5), stay: E.v(.6, 1.2), cane: true }); },
    // Alone. Halfway in he has to stop.
    grief(E) {
      const { me } = E, t0 = E.v(.4, .7); E.ajar = .92; E.wheel(-9, 1, 1.25); E.light('day', [[0, .055]]); E.stir(0, .7); me.start(DX, 5.45, PI, t0); me.go([[DX, 4.9], [-1.60, 3.62]], { clip: 'heavyWalk', to: PI - .42, roll0: true, v: me.pace('heavyWalk') * 1.20, turnOut: 1.6 }); const s = me.do('sink', { speed: 1.05, fade: .5 }); me.hold('bowed', E.v(.6, 1.3), { fade: .2 }); const h = me.do('harden', { speed: 1.06, fade: .3 }); me.t -= .35; E.shut(s.t0 + .2, 2.4);
      for (const i of [0, 1]) E.light(i, [[0, .45], [h.t0, .45], [h.t1 + 1, 1]]); E.light(4, [[0, 1.2]]); E.shot(0, E.chance(.5) ? cam([.95, 1.34, .55], [.55, 1.34, 1.05], [-1.50, 1.14, 4.6], [-1.58, 1.10, 3.7], 38, 32, ease) : cam([.65, .70, 1.95], [.38, .82, 2.10], [-1.50, 1.04, 4.6], [-1.58, 1.04, 3.7], 38, 33, ease), { from: me.from + .9, w: 1 }); E.shot(s.t0 + (s.t1 - s.t0) * .70, on([-.62, 1.34, 2.28], [-.74, 1.36, 2.40], 31, 25, { dy: -.06 }), { from: h.t0 - .7, w: 1.25 }); E.toAct({ jump: true, away: E.v(1.6, 1.9) }); E.pre = 'close';
    },
  },
};

/** One of the four for this client. The same stream of numbers gives the same film; when something is missing the next one is tried, and at last null: the plain entrance. */
export function planEntrance(o) {
  try {
    const all = STAGE[o.id]; if (!all || !o.first) return null; const names = Object.keys(all), start = Math.floor(o.r() * names.length) % names.length, seed = Math.floor(o.r() * 1e9);
    for (let i = 0; i < names.length; i++) {
      const name = names[(start + i) % names.length];
      try {
        const E = new Entrance({ ...o, r: rng(seed + i * 101) }); for (let k = 0; k < 4; k++) E.r(); E.name = name; all[name](E);
        const p = E.me.pose(E.was); if (!Number.isFinite(E.arrive + E.cut + p.x + p.z + p.yaw) || E.was < 4 || E.was > 24 || E.arrive < 2 || E.arrive > 9.5) throw new Error('no proper length'); return E;
      } catch (e) { console.warn(`entrance ${name}:`, e.message || e); }
    }
  } catch (e) { console.error(e); } return null;
}

/** Dark; a light comes up slowly over somebody who has been in that chair all along. cane = it begins with two old hands, lit from far off, and the lamp above him comes later. */
function seatedInTheDark(E, sleep, wake, { dark, stay, cane = false }) {
  if (E.first.x === CHAIR.x && E.first.z === CHAIR.z) throw new Error('the act begins in that chair'); const { me } = E; me.start(CHAIR.x, CHAIR.z, CHAIR.yaw, 0); me.hold(sleep, dark + stay, { fade: 0, at: E.r() }); const w = me.do(wake, { fade: .5 }), up = me.do('standUp', { fade: .4 });
  NIGHT(E, .02); E.light('air', [[0, .42], [dark, .5], [w.t1, .8], [up.t1 + 1, 1]]); E.light(3, [[0, .16], [w.t1, .30], [up.t1 + 1, 1]]); E.light(1, [[0, .02], [cane ? dark * .6 : .9, .02], [dark + .8, .62], [w.t1, .85], [up.t1 + 1, 1]]); E.light(0, cane ? [[0, .02], [.4, .02], [dark * .7, .36], [up.t0 - .3, .36], [up.t1 + 1.2, 1]] : [[0, .02], [up.t0 - .3, .02], [up.t1 + 1.2, 1]]); E.light(2, [[0, .02], [up.t0, .02], [up.t1 + 1, 1]]); E.light(4, [[0, .15], [up.t0, .15], [up.t1 + 1, 1]]);
  E.shot(0, E.chance(cane ? .7 : .5) ? (cane ? cam([-.15, 1.02, -1.15], [.08, 1.06, -1.06], [1.70, .90, -1.82], [1.70, 1.10, -1.83], 17, 21, ease) : cam([-1.70, 1.34, 2.05], [-1.25, 1.24, 1.45], [1.45, .92, -1.7], [1.66, .96, -1.85], 36, 29, ease)) : cam([.25, 1.78, 2.30], [.35, 1.46, 1.30], [1.55, .90, -1.7], [1.70, .96, -1.88], 34, 30, ease), { from: dark + stay - 1.7, w: 1.1 }); E.shot(w.t0 + .10, cane ? on([1.84, .94, -1.04], [1.79, 1.04, -1.02], 26, 23, { dy: -.02 }) : on([.12, 1.19, .22], [.20, 1.17, .02], 20, 16, { dy: -.04 }), { from: w.t0 + .15, w: .95 }); /* only the eyes move at first: close, and from below the brow of a bowed head */ E.shot(up.t0 + .30, on([-.35, 1.42, .95], [-.20, 1.46, .82], 34, 30, { dy: -.14 }), { w: 1 }); E.toAct({ see: 1.3 }); E.pre = 'medium';
}
