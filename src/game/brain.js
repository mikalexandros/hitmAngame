// THE HIDDEN DIRECTOR. Decides who the target is, who is after you, when, and how it ends. Pure logic: nothing here draws.
//
// ROUND MOOD (one per player, on that player's own computer)
//
//      +--> CALM ----time----> BUILD --pressure full--> PEAK --threats over--> RELEASE --+
//      |    look around        baits, tells, small      one or two real        nothing    |
//      |    ambient life       distractions             threats from the deck  new        |
//      +------------------------------------------time------------------------------------+
//      Behaviour feeds the pressure: gun in hand, being near the target, standing alone, standing still, running, heat, time.
//      Reactions skip the queue: a gun in public -> witness -> police; closing in on the target -> bodyguard.
//
// THREAT (every card in the deck runs through the same chart)
//
//      COME ----> TELL ----> WINDOW ----> STRIKE ----> AFTER ----> gone
//      blends in  readable   last chance  shots, grab  walks off, may start a CHAIN (another card, a little later)
//        |          |          |          or impact      ^
//        +----------+----------+---- lost you, innocent, shot down, you were captured ----+
//      A strike may never begin without a TELL and a WINDOW, and never within TUNE.fair.strikeGap of the one before.
//
// TARGET    walks (own route, own habits) --suspicion full--> runs / freezes / shoots and runs --> hides --> rejoins its route
//           The whole route is a pure function of the clock plus the short list of scares, so every player sees the same.
//
// WHO DECIDES WHAT
//      A threat belongs to the player it is aimed at. That client alone moves it from phase to phase and rolls the hits; the others
//      play the same scene from the events. Each phase event is complete by itself, so late, repeated or missed events do no harm.
//      The shooter decides what a shot hit. There is no host: any player can leave at any moment.
//
// INPUT, every frame:  const intents = brain.tick(t, dt, me, party)     (use the list before the next tick; it is reused)
//      me    { id, x, y, z, yaw (as in player.js), speed, state:'hunt'|'held'|'down', drawn: gun visible, ammo,
//              wriggle: total number of fresh movement key presses or stick flicks so far }
//      party Map or array of the OTHER players, same fields (id on each, or as the Map key)
//      brain.shot(t, me, ray {x,y,z,dx,dy,dz}, hit walker or null, distance) -> 'target'|'threat'|'wrong'|'van'|'miss'
//      brain.hear([n, type, ...], fromId)   one event out of another player's g.e, oldest first; repeats are ignored
//      me.id must be the same id under which the others know this player. Pass ctx.collide and ctx.movers to the constructor, or people
//      only avoid buildings. Draw everything actors() pushes with the crowd, after the walkers; crowd.draw must honour w.over and out.s.
//      brain.target is itself a walker: `hit === brain.target` when it is shot. pickTarget(seed, round) gives its kind to the briefing.
//      brain.dispose() at the end of the round (gives the borrowed walkers back)
//
// OUTPUT, intents:
//      {type:'share', e:[type,...]}                   put on the net as the next event: [n, ...e]
//      {type:'warn', kind, level 0..1, x, y, z, key}  a readable tell started. kinds: watched, aim, behind, van, car, taxi, glint, laser, bag,
//                                                     police, order, block, line (also x2,z2), quarrel, noticed
//      {type:'distract', kind, x, z, dur}             something harmless (or not) that wants your attention
//      {type:'shot', x,y,z, tx,ty,tz, at, mine, hit, by}   a gun fires in the world: flash, sound, tracer. at = player id or null
//      {type:'blast', x, z, r}                        the bag goes off
//      {type:'hurt', amount, x, z, by, hp, down, px, pz}   you are hit from (x,z). px,pz = push direction. down = out of the round
//      {type:'grab', key, dur, need}                  you are held: freeze walking, let the player struggle
//      {type:'struggle', k 0..1} / {type:'loose'}     progress / you broke free
//      {type:'taken', kind:'cell'|'coffin'|'van', seed, ammo, vanSpot:[x,z,yaw], back:[x,z]}   abducted; back = where to return
//      {type:'freed', how:'player'|'crowd', x, z}     the van is open
//      {type:'cleared'}                               the police let you go
//      {type:'target', what:'fled'|'down', by, x, z}  what happened to the target
//      {type:'wrong', x, z}                           you shot someone who had nothing to do with it
//      {type:'mood', stage}                           for the music
//
// WORLD, every frame: brain.actors(t, push) people (walkers with role, holds:'pistol'|'phone'|'bag'|null)
//      brain.vehicles(t, push) { kind:'van'|'sedan'|'taxi', x, y, z, yaw (0 = +z), v, door 0..1, window 0..1, held: player id|null }
//      brain.things(t, push)   { kind:'bag'|'glint', x, y, z, k 0..1 }
//      brain.mood { stage, tension 0..1, heat 0..1, hp 0..1 }
//      brain.targetPose() { x, y, z, yaw, kind, clip, phase, dead } of the target as it is now, or null before the first tick (one object, reused)
import { rng } from '../kit.js';
import { AVE, BOUNDS, BUILDINGS, Collide, CURB, CYCLE, STREETS, TKTS, WALK, eastLine, groundY, isRoad, westLine } from '../layout.js';
import { LEAN } from '../style.js';
import { PEOPLE } from '../people.js';
import { buildWalkers, dice, fallen, kin, PHONE_CLIPS, Tour, walkGrid } from '../paths.js';
import { LOOKS } from './looks.js';
import { HIDEOUTS, hideoutOf } from '../city/hideout.js';

// ---------------------------------------------------------------------------------------------------------
// EVERYTHING YOU CAN TUNE. Seconds and metres. Lists of four are for 1, 2, 3 and 4 players.

export const TUNE = {
  mood: {
    grace: 32,                    // quiet at the start of the hunt, always
    calm: [24, 42],               // time to look around
    calmScale: [1.15, 1, .9, .8],
    release: [10, 16],            // nothing new happens
    peakMax: 60,                  // a peak never lasts longer
    ambientCalm: [13, 24],        // between small things around you
    ambientBuild: [8, 14],
    second: .30,                  // chance of a second card in a peak, grows with the minutes played
  },
  pressure: {                     // per second; the peak comes at 1
    base: .012, drawn: .030, nearTarget: .030, alone: .015, still: .014, run: .007, heat: .030, minute: .002,
    max: .085, scale: [.85, 1, 1.05, 1.1],
  },
  fair: {
    react: [1.25, 1.1, 1, .92],   // stretches every warning
    lethal: [1, 1, 2, 2],         // dangerous threats at once, over the whole party
    strikeGap: 4,                 // between two strikes on the same player
    mercy: 1.5,                   // between two hits
    floor: .15,                   // what is left after the first hit from full health, however hard
    chanceMax: .72, far: .018, dodge: .085, still: .12, // hit chance: ceiling, loss per metre, loss per m/s sideways, gain when standing
    regenAfter: 9, regen: .05,
  },
  heat: { drawn: .035, shot: .16, wrong: .55, cop: .6, decay: .012, police: .42, crowd: 12 }, // crowd = metres within which a gun is seen
  target: {
    slot: 48, habit: .62, hold: [4, 8],              // one possible habit per slot, seconds it lasts
    see: 14, cone: .25, drawn: .85, stare: .15, rush: .4, calm: .12, // noticing: range, front cone (cosine), suspicion per second, loss
    hear: 42, rate: 3.3, run: [5, 9], hide: [6, 14], catchUp: .4,    // fleeing: warp of the walking pace, then rejoin
    armed: .38, dmg: .5, aim: .5, first: 1.7, gap: 1.1, shots: 2,
  },
  grab: { chase: 4.6, speed: 3.6, reach: .95, dur: 3.4, presses: [7, 9, 10, 11] }, // running (5.2) outpaces a grab, walking does not
  captive: { coffinAmmo: 5, luckAfter: 45, luckEvery: 12, luck: [.34, .16, .12, .1], refresh: 9 }, // van: the crowd may open it
  react: { police: 3.4, guard: 2.4, witness: 45, cool: 40 },
};

// ---------------------------------------------------------------------------------------------------------
// Small tools

const DAY = 172800, COME = 0, TELL = 1, WINDOW = 2, STRIKE = 3, AFTER = 4, TAU = Math.PI * 2, STEP = .25;
const STEAM = { 46: -47, 44: -42, 45: -19.5, 47: 19 }; // x of the steam stacks standing in the roadway (props.js)
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), smooth = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
const turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a)), r2 = (v) => Math.round(v * 100) / 100;
/** Seconds from t0 to t on the shared clock, also across its wrap. Negative when t0 is still to come. */
const since = (t, t0) => { const d = (t - t0) % DAY; return d > DAY / 2 ? d - DAY : d < -DAY / 2 ? d + DAY : d; };
const clockAt = (t) => ((t % DAY) + DAY) % DAY;
/** A small whole number out of anything; the same everywhere. */
function hash(...parts) { let h = 2166136261; for (const p of parts) { const s = String(p) + '|'; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); } h >>>= 0; return ((h ^ (h >>> 20)) & 0xfffff) + 1; }
const span = (rnd, [a, b]) => a + rnd() * (b - a);
/** How far something has been slowed after u seconds, easing in over a. */
const ramp = (u, a) => (u <= 0 ? 0 : u < a ? u * u / (2 * a) : u - a / 2);
const baseOf = (kind) => kind.split('#')[0], ordinary = (kind) => /^(man|woman)(#|$)/.test(kind);
const inAve = (x) => x > AVE.x0 - .4 && x < AVE.x1 + .4;
const mayCross = (t) => { const c = clockAt(t) % CYCLE; return c >= WALK[0] && c <= WALK[1] - 6; };

const INSTEAD = { run: 'walk', aim: 'stand', fire: 'aim', hurt: 'stand', fall: 'hurt', dead: 'fall', cower: 'look', phone: 'stand', point: 'look', handsUp: 'stand', grab: 'point', argue: 'look', dance: 'look', sit: 'stand', film: 'look', look: 'stand', stand: 'walk' };
/** Actions that a body never does the same way twice. The first name is what the cards ask for. */
const VARY = { stand: ['stand', 'stand2', 'stand3', 'stand4', 'waitShift'], look: ['look', 'look2', 'look3'], cower: ['cower', 'cower2'], dance: ['dance', 'dance2'], hurt: ['hurt', 'hurt2', 'hurt3'], argue: ['argue', 'argue', 'angryArms', 'rage'], phone: ['phone', 'phoneCall'], film: ['film', 'photo'], run: ['run', 'run2', 'run3'], flee: ['runPanic', 'run', 'runLookBack', 'run2', 'runLookBack', 'run3'] };
const RUNS = /^run/, BRAKE = .75; // seconds from a run to standing
/** The clip this person has for that action. */
function clipFor(person, name) { const c = PEOPLE[person].clips; for (let i = 0; i < 5 && !c[name]; i++) name = INSTEAD[name] || 'stand'; return c[name] ? name : Object.keys(c)[0]; }
const clipDur = (person, clip) => PEOPLE[person].clips[clip].dur || 1;
const walkStride = (person) => PEOPLE[person].stride || 1.4, strideOf = (person, clip) => PEOPLE[person].clips[clip].stride || walkStride(person);
const runStride = (person) => { const p = PEOPLE[person]; return p.runStride || (p.clips.run && p.clips.run.stride) || walkStride(person) * 1.75; };

// Straight sight lines on the plan of the city
const WALLS = Object.entries(BUILDINGS).map(([name, b]) => ({ name, e: b.poly.map((a, i) => { const q = b.poly[(i + 1) % b.poly.length], l = Math.hypot(q[0] - a[0], q[1] - a[1]); return [a[0], a[1], -(q[1] - a[1]) / l, (q[0] - a[0]) / l]; }) }));
WALLS.push({ name: 'steps', e: [[TKTS.x0, TKTS.zTop, 0, 1], [TKTS.x1, TKTS.zTop, 1, 0], [TKTS.x1, TKTS.zBack, 0, -1], [TKTS.x0, TKTS.zBack, -1, 0]] });
function clear(x0, z0, x1, z1, skip) {
  const dx = x1 - x0, dz = z1 - z0;
  for (const w of WALLS) {
    if (w.name === skip) continue;
    let a = 0, b = 1;
    for (const [px, pz, nx, nz] of w.e) {
      const d = (x0 - px) * nx + (z0 - pz) * nz, v = dx * nx + dz * nz;
      if (Math.abs(v) < 1e-9) { if (d > 0) { a = 2; break; } continue; }
      const k = -d / v; if (v < 0) { if (k > a) a = k; } else if (k < b) b = k;
      if (a > b) break;
    }
    if (a < b) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------------
// Wardrobe

const TAGGED = { // words to look for in LOOKS tags, best first; the first one that fits the most wins
  police: ['police', 'officer', 'cop', 'uniform'], suit: ['suit', 'tie', 'black', 'dark', 'sunglasses'], tourist: ['camera', 'backpack', 'cap', 'shorts', 'tourist'],
  courier: ['courier', 'delivery', 'bag', 'backpack', 'helmet'], beggar: ['blanket', 'beanie', 'worn', 'hood', 'beard'], costume: ['costume', 'mask', 'mascot', 'reaper'], tough: ['hood', 'hoodie', 'leather', 'beanie', 'dark'],
};
/** rare = looks nobody in the street may wear by accident (the police officer). */
const kinds = (rare = false) => { const k = Object.keys(LOOKS).filter((n) => PEOPLE[n] && ordinary(n) && (rare || !PEOPLE[n].rare)).sort(); return k.length ? k : Object.keys(PEOPLE).filter(ordinary).sort(); };
const tagsOf = (kind) => (LOOKS[kind] && LOOKS[kind].tags) || [];

/** Who is wanted this round. The briefing shows this person; every client gets the same answer. */
export function pickTarget(seed, round = 0) {
  const all = kinds(), sign = (k) => tagsOf(k).slice().sort().join('+'), count = new Map(); for (const k of all) count.set(sign(k), (count.get(sign(k)) || 0) + 1);
  const single = all.filter((k) => count.get(sign(k)) === 1), dressed = (single.length ? single : all).filter((k) => !tagsOf(k).some((g) => /police|uniform|costume/i.test(g))), from = dressed.length ? dressed : all;
  return from[Math.floor(rng(hash(seed, round, 'who'))() * from.length) % from.length];
}

function dress(role, rnd, not) {
  const want = TAGGED[role] || [], special = Object.keys(PEOPLE).filter((k) => !ordinary(k) && !/^(stray|reaper|raccoon):/.test(k) && want.some((w) => k.toLowerCase().includes(w))).sort(); if (special.length) return special[Math.floor(rnd() * special.length) % special.length];
  const all = kinds(role === 'police').filter((k) => k !== not); let best = [], top = 0;
  for (const k of all) { const g = tagsOf(k).join(' ').toLowerCase(); let s = 0; want.forEach((w, i) => { if (g.includes(w)) s += want.length - i; }); if (s > top) { top = s; best = [k]; } else if (s === top) best.push(k); }
  const from = best.length ? best : all.length ? all : kinds(); return from[Math.floor(rnd() * from.length) % from.length];
}

// ---------------------------------------------------------------------------------------------------------
// THE TARGET

/** Heading for somebody who goes down at (x, z): as they stood, or turned as far as it takes to lie clear of walls and furniture. */
function layDown(grid, x, z, yaw, clip) {
  if (!grid) return yaw; const both = clip !== 'fall'; for (const o of [0, .5, -.5, 1, -1, 1.6, -1.6, 2.3, -2.3, 3.1]) { const a = yaw + o, s = Math.sin(a), c = Math.cos(a); let ok = true; for (const d of [.5, .95, 1.4]) if (!grid.c.clear(x - s * d, z - c * d, .17) || (both && !grid.c.clear(x + s * d, z + c * d, .17))) { ok = false; break; } if (ok) return a; } return yaw;
}

let book = null; // the full crowd's routes, the same on fast and slow computers
const routeBook = () => {
  if (book) return book;
  const o = {}, all = buildWalkers({ low: false }); book = all.filter((w) => {
    if (!ordinary(w.person) || !w.loop || w.party) return false; // whoever is wanted walks alone
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, seen = 0;
    for (let i = 0; i < 20; i++) { o.hide = false; w.at(i * 31, o); if (o.hide) return false; x0 = Math.min(x0, o.x); x1 = Math.max(x1, o.x); z0 = Math.min(z0, o.z); z1 = Math.max(z1, o.z); if (Math.abs(o.x) < 56) seen++; }
    return (x1 - x0) + (z1 - z0) > 45 && seen >= 14; // really goes somewhere, and mostly through the square
  });
  if (!book.length) book = all.filter((w) => ordinary(w.person)); return book;
};

const T_WALK = 0, T_RUN = 1, T_HIDE = 2, T_AIM = 3, T_WAIT = 4;

class Target {
  constructor(seed, kind) {
    const rnd = rng(hash(seed, 'route')), same = routeBook().filter((w) => baseOf(w.person) === baseOf(kind)), list = same.length ? same : routeBook();
    this.seed = seed; this.person = kind; this.tags = tagsOf(kind); this.role = 'target'; this.brain = 'target'; this.holds = null; this.base = list[Math.floor(rnd() * list.length) % list.length];
    const own = ['phone', 'look', 'film', 'waitWatch', 'waitHands', 'point', 'phoneCall', 'photo', 'selfie', 'lookUp', 'checkBag', 'tieShoe', 'foldArms', 'pointSign', 'stretch', 'yawn', 'rub', 'tapFoot'].filter((c) => PEOPLE[kind].clips[c]); this.habits = []; while (own.length && this.habits.length < 5) this.habits.push(own.splice(Math.floor(rnd() * own.length), 1)[0]);
    if (!this.habits.length) this.habits.push(clipFor(kind, 'look'));
    this.armed = rnd() < TUNE.target.armed; this.nerve = rnd(); // both only show in how they react
    this.scares = []; this.dead = null; this.grid = null; this.eye = { x: 0, y: 0, z: 0 }; this.eyeK = 0; this.kind = kind; this.slot = null; this.px = 0; this.pz = 0; this.pyaw = 0; this.err = null;
    this.run = clipFor(kind, 'run'); this.stride = this.run === 'run' ? runStride(kind) : strideOf(kind, this.run); this.o = {}; this.h = {}; this.c = { n: '', p: 0 };
  }
  where(tau, o) { o.y = CURB; o.mix = 0; o.clip2 = null; this.base.at(clockAt(tau), o); return o; }
  /** Metres along the own loop at that time, and whether they stand still or are off the path there. */
  mark(tau, o) { this.where(tau, o); return this.base.day ? this.base.day.s : 0; }
  /** The time at which the own route is `d` metres further on (dir 1) or back (dir -1) than at `tau`. Stops on the way are simply left out. */
  further(tau, dir, d, o) {
    const B = this.base, D = B.loop.D, s0 = this.mark(tau, o); let was = s0, got = 0;
    for (let q = 0; q < 1300; q++) { tau += dir * STEP; const s = this.mark(tau, o); let e = s - was; if (e > D / 2) e -= D; else if (e < -D / 2) e += D; was = s; got += e * dir; if (got >= d) return e * dir > 1e-4 ? tau - dir * STEP * Math.min(1, (got - d) / (e * dir)) : tau; } return tau;
  }
  /** How sharply the path turns s metres along, in radians per metre. */
  bend(s) { const L = this.base.loop, n = L.N, k = Math.max(4, Math.min(n - 4, Math.round(s / L.h))); return (L.A[k + 4] - L.A[k - 4]) / (8 * L.h); }

  /** The habit of this stretch of time: a stop to do something personal, after which the walk picks up a little. */
  habit(t) {
    const S = TUNE.target.slot, k = Math.floor(clockAt(t) / S); if (this.slot && this.slot.k === k) return this.slot;
    const r = rng(hash(this.seed, 'habit', k)), on = r() < TUNE.target.habit, t0 = k * S + 2 + r() * 10, clip = this.habits[(k * 2 + this.seed) % this.habits.length], c = PEOPLE[this.person].clips[clip], hold = c && c.once ? c.dur : span(r, TUNE.target.hold), s = { k, on, t0, hold, clip, turn: /look|photo|film|selfie|point/i.test(clip) ? (r() - .5) * 1.8 : (r() - .5) * .5 }, o = this.o;
    if (on) { // never with a foot in the avenue, nor while already waiting for something
      this.where(t0 - .5, o); const x = o.x, z = o.z; this.where(t0 + .5, o); if (Math.hypot(o.x - x, o.z - z) < .6 || isRoad(o.x, o.z)) s.on = false;
      for (let u = 0; s.on && u < hold * (1 + 1 / TUNE.target.catchUp) + 2; u += 1.5) { this.where(t0 + u, o); if (inAve(o.x)) s.on = false; }
    }
    return (this.slot = s);
  }
  habitLag(t, out) {
    const s = this.habit(t), u = clockAt(t) - s.t0; if (out) out.w = 0; if (!s.on || u <= 0) return 0;
    if (out) { out.w = smooth(u / .5) * (1 - smooth((u - s.hold) / .6)); out.clip = s.clip; out.u = u; out.turn = s.turn; }
    return Math.max(0, ramp(u, .5) - (1 + TUNE.target.catchUp) * ramp(u - s.hold, .7));
  }

  /** Last scare that still has its hold on the walk at time t, looking only at the first n. */
  active(t, n = this.scares.length) { for (let i = n - 1; i >= 0; i--) { const s = this.scares[i], u = since(t, s.t0); if (u >= 0) return s.lag && u < s.end ? s : null; } return null; }
  lagOf(t, n) { const s = this.active(t, n); if (!s) return this.habitLag(t); const f = since(t, s.t0) / STEP, i = Math.min(s.lag.length - 2, Math.floor(f)); return s.lag[i] + (s.lag[i + 1] - s.lag[i]) * Math.min(1, f - i); }

  /** Works out, once, how a scare plays: aim, run along the own route, hide, find the way back into the rhythm of the city. */
  plan(s, n) {
    const F = TUNE.target, r = rng(hash(this.seed, 'scare', s.from, r2(s.t0))), runT = span(r, F.run), hideT = span(r, F.hide) * (s.mode === 'freeze' ? .8 : 1), aimT = F.first + F.gap * (F.shots - 1) + .7;
    const V = F.rate * 1.3, trial = s.from === '?', lag = [this.lagOf(s.t0, n)], code = [], from = [0], prev = [T_WALK], dist = [0], a = this.o, b = this.h; let stage = s.mode === 'shoot' ? T_AIM : s.mode === 'freeze' ? T_HIDE : T_RUN, u = 0, last = -1, brk = -1; s.settled = 0; s.brk = undefined;
    for (let j = 0; j < 2400; j++) {
      if (trial && stage === T_WALK) break;
      const t = s.t0 + j * STEP, L = lag[j]; let N = L, c = stage, over = false;
      if (stage === T_AIM) { N = L + STEP; if (u + STEP >= aimT) over = true; }
      else if (stage === T_RUN) { // metre by metre along the own loop, slower round corners, and to a halt over the last steps
        const at = this.mark(t - L, a), off = Math.abs(this.base.day.lat), still = this.base.day.still, turn = Math.abs(this.bend(at + s.dir * 1.2)); if (brk < 0 && u >= runT && (!isRoad(a.x, a.z) || u > runT + 6) && (off < .25 && !still || u > runT + 14)) { brk = u; s.brk = j * STEP; }
        const v = V * Math.min(1, (u + STEP) / .6) * Math.max(.62, 1 - turn * .9) * (brk < 0 ? 1 : Math.max(0, 1 - (u - brk + STEP / 2) / BRAKE)); N = v > .05 ? t + STEP - this.further(t - L, s.dir, v * STEP, b) : L + STEP; this.where(t + STEP - N, b); over = brk >= 0 && u + STEP >= brk + BRAKE;
      }
      else if (stage === T_HIDE) { N = L + STEP; over = u >= hideT; }
      else { const want = this.habitLag(t + STEP), d = L - want; if (Math.abs(d) < .06) { lag.push(want); dist.push(dist[j]); code.push(T_WALK); from.push(from[j]); prev.push(prev[j]); break; } N = d > 0 ? L - Math.min(d, STEP * F.catchUp) : L + Math.min(-d, STEP * .45); }
      if (stage === T_RUN || stage === T_WALK) { // nobody steps out in front of the avenue's traffic
        this.where(t - L, a); this.where(t + STEP - N, b); if (!inAve(a.x) && inAve(b.x) && !mayCross(t)) { N = L + STEP; c = T_WAIT; if (stage === T_RUN && u > runT) { over = true; brk = -1; } }
      }
      dist.push(dist[j] + (c === T_RUN ? Math.hypot(b.x - a.x, b.z - a.z) : 0));
      lag.push(N); code.push(c); if (c !== last) { from[j] = j; prev[j] = last < 0 ? T_WALK : last; } last = c; from.push(from[j]); prev.push(prev[j]); u += STEP;
      if (over) { if (stage === T_AIM) stage = T_RUN; else if (stage === T_RUN) stage = T_HIDE; else { stage = T_WALK; } if (stage === T_HIDE) s.settled = (j + 1) * STEP; u = 0; }
    }
    s.lag = lag; s.dist = dist; s.code = code; s.from0 = from; s.prev = prev; s.end = (lag.length - 1) * STEP; return s;
  }
  /** A scare: mode 'run' | 'freeze' | 'shoot', dir +1 or -1 along the route. Any order of arrival gives the same result. */
  scare(t0, mode, dir, x, z, from, now) {
    if (this.scares.some((s) => s.from === from && Math.abs(since(s.t0, t0)) < .02)) return false;
    const old = { x: 0, z: 0 }; if (now !== undefined) { this.at(now, this.o2 || (this.o2 = {})); old.x = this.o2.x; old.z = this.o2.z; }
    const raw = (this.raw || (this.raw = [])); raw.push({ t0, mode, dir, x, z, from }); raw.sort((a, b) => since(a.t0, b.t0) || (a.from < b.from ? -1 : 1)); if (raw.length > 40) raw.shift();
    this.scares = []; for (const s of raw) { const p = this.scares[this.scares.length - 1]; if (p) { const u = since(s.t0, p.t0); if (u < p.settled + 1.5) continue; } s.lag = null; this.plan(s, this.scares.length); this.scares.push(s); }
    if (now !== undefined && since(now, t0) > .3) { this.err = null; this.at(now, this.o2); const ex = old.x - this.o2.x, ez = old.z - this.o2.z; if (Math.hypot(ex, ez) < 7 && clear(old.x, old.z, this.o2.x, this.o2.z)) this.err = { x: ex, z: ez, t: now }; }
    return true;
  }
  /** Which way along the own route gets furthest from (x,z)? Returns [direction, metres gained]. */
  escape(t, x, z) {
    this.where(t - this.lagOf(t), this.o); const d0 = Math.hypot(this.o.x - x, this.o.z - z); let best = 1, gain = -1e9;
    for (const dir of [1, -1]) { const s = this.plan({ t0: t, mode: 'run', dir, x, z, from: '?' }, this.scares.length), i = Math.min(s.lag.length - 1, Math.round((s.settled || 0) / STEP)); this.where(t + i * STEP - s.lag[i], this.o); const g = Math.hypot(this.o.x - x, this.o.z - z) - d0; if (g > gain) { gain = g; best = dir; } }
    return [best, gain];
  }
  die(t, by, x, z, yaw) { if (this.dead) { const d = since(this.dead.t, t); if (d < 0 || (d === 0 && this.dead.by <= by)) return false; } this.dead = { t, by, x, z, yaw }; return true; }

  shape(code, t, u, out, run) { // clip and phase for one part of the plan. Both come from the metres covered, so feet stay on the ground.
    const c = this.c;
    if (code === T_WALK) { c.n = out.clip; c.p = out.phase; } else if (code === T_RUN) { const n = this.runner || this.run; c.n = n; c.p = run / ((PEOPLE[this.person].clips[n].stride || this.stride) * (out.s || 1)); }
    else if (code === T_AIM) { const F = TUNE.target, k = u - F.first, i = Math.floor(k / F.gap), v = k - i * F.gap; c.n = clipFor(this.person, k >= 0 && i < F.shots && v < .55 ? 'fire' : 'aim'); c.p = c.n === 'fire' ? v / clipDur(this.person, c.n) : u / clipDur(this.person, c.n); }
    else { c.n = code === T_HIDE ? kin(PEOPLE[this.person].clips, clipFor(this.person, 'cower'), this.luck || 0) : clipFor(this.person, 'look'); c.p = u / clipDur(this.person, c.n); }
    return c;
  }
  at(t, out) {
    const D = this.dead;
    if (D && since(t, D.t) >= 0) {
      if (!D.pair) { const p = fallen(PEOPLE[this.person].clips, dice(D.t, D.x, D.z)); D.pair = [clipFor(this.person, p[0]), clipFor(this.person, p[1])]; D.lay = layDown(this.grid, D.x, D.z, D.yaw, D.pair[0]); }
      const u = since(t, D.t), f = D.pair[0], d = clipDur(this.person, f), end = D.pair[1]; this.where(D.t, out); out.lean = 0; out.x = D.x; out.z = D.z; out.y = groundY(D.x, D.z); out.yaw = D.yaw + turnTo(D.yaw, D.lay) * smooth(u / d); out.clip2 = null; out.phase2 = 0; out.mix = 0; out.gazeK = 0; out.pin = u > d * .4;
      if (u < d || end === f) { out.clip = f; out.phase = Math.min(1, u / d); } else { out.clip = end; out.phase = (u - d) / clipDur(this.person, end); } return;
    }
    const s = this.active(t);
    if (!s) {
      const h = this.h; h.w = 0; const lag = this.habitLag(t, h); this.where(t - lag, out);
      if (h.w > 0) { const c = clipFor(this.person, h.clip); out.clip2 = c; out.phase2 = h.u / clipDur(this.person, c); out.mix = h.w; out.yaw += h.turn * h.w; out.gazeK *= 1 - h.w; if (h.w > .1) out.pin = false; }
    } else {
      const u = since(t, s.t0), i = Math.min(s.code.length - 1, Math.floor(u / STEP)), f = Math.min(1, u / STEP - i), code = s.code[i], was = s.prev[i], w = smooth((u - s.from0[i] * STEP) / .32);
      this.where(t - (s.lag[i] + (s.lag[i + 1] - s.lag[i]) * f), out); const back = s.dir < 0, off = (c) => (back && (c === T_RUN || c === T_HIDE) && s.mode !== 'freeze' ? Math.PI : 0), day = this.base.day;
      if (s.luck === undefined) { s.luck = dice(s.t0, s.x, s.z); s.runner = kin(PEOPLE[this.person].clips, 'runPanic', s.luck); if (!(s.runner in PEOPLE[this.person].clips)) s.runner = this.run; } this.luck = s.luck; this.runner = s.runner;
      if (code !== T_WALK) { out.pin = false; out.gazeK = 0; }
      if (code === T_RUN && day) { const run = s.dist[i], k = smooth(run / 5) * (1 - (s.brk === undefined ? 0 : smooth((u - s.brk) / BRAKE)) * (Math.abs(day.lat) < .3 ? 1 : 0)); out.x -= Math.cos(day.yaw) * day.lat * k; out.z += Math.sin(day.yaw) * day.lat * k; out.yaw += turnTo(out.yaw, day.yaw) * smooth((u - s.from0[i] * STEP) / .4); }
      let yaw = out.yaw + off(was) + (off(code) - off(was)) * w; const look = Math.atan2(s.x - out.x, s.z - out.z); if (code === T_AIM) yaw += turnTo(yaw, look) * w; else if (was === T_AIM && w < 1) yaw += turnTo(yaw, look) * (1 - w);
      const uc = u - s.from0[i] * STEP, run = s.dist[i] + (s.dist[i + 1] - s.dist[i]) * f; let c = this.shape(code, t, code === T_AIM ? u : uc, out, run); const n = c.n, p = c.p;
      if (w < 1) { c = this.shape(was, t, was === T_AIM ? u : uc, out, run); out.clip2 = c.n; out.phase2 = c.p; out.mix = 1 - w; } else if (code !== T_WALK) { out.clip2 = null; out.mix = 0; out.phase2 = 0; }
      if (code === T_RUN && w >= 1) { // a look over the shoulder now and then; at the end the heels dig in
        const C = PEOPLE[this.person].clips, k = Math.floor(uc / 2.6), v = uc - k * 2.6, z = s.brk === undefined ? -1 : u - s.brk; if (z >= 0 && 'skid' in C) { out.clip2 = 'skid'; out.phase2 = Math.min(.999, z / Math.max(BRAKE, C.skid.dur)); out.mix = smooth(z / .15); }
        else if ('runLookBack' in C && dice(s.t0, k) < .5) { out.clip2 = 'runLookBack'; out.phase2 = p; out.mix = smooth((v - .5) / .3) * smooth((2 - v) / .3); }
      }
      out.lean = 0; if (code === T_RUN && day) { const l = -this.bend(day.s) * s.dir * .32; out.lean = clamp(l, -.17, .17); }
      out.clip = n; out.phase = p; out.yaw = yaw;
    }
    if (this.err) { const k = 1 - smooth(since(t, this.err.t) / 1.2); if (k <= 0) this.err = null; else { out.x += this.err.x * k; out.z += this.err.z * k; } }
    if (this.eyeK > .05) { out.gaze = this.eye; out.gazeK = this.eyeK; } // someone is watching: it shows before anything happens
  }
}

// ---------------------------------------------------------------------------------------------------------
// ACTORS: the people a threat is made of. They are steered here and drawn by the crowd like everyone else.

let bodies = 0; const GAITS = ['walk', 'walkBrisk', 'walkProud', 'walkEasy', 'walkHeavy', 'walkPockets'];
class Actor {
  constructor(T, role, person, x, z, yaw) {
    this.person = person; this.role = role; this.brain = 'actor'; this.threat = T; this.i = T.actors.length; this.holds = null; this.id = ++bodies; this.px = x; this.pz = z; this.py = groundY(x, z); this.ya = yaw; this.v = 0;
    this.ph = (bodies * .37) % 1; this.pr = 0; this.clip = clipFor(person, 'stand'); this.ct = 0; this.clip0 = null; this.ct0 = 0; this.rev = false; this.rev0 = false; this.down = null; this.gone = false; this.from = null; this.stuck = 0; this.veer = 0; this.vt = 0; this.ex = 0; this.ez = 0; this.goal = null; this.size = 1;
    const C = PEOPLE[person].clips, own = GAITS[bodies % GAITS.length]; this.gait = C[own] ? own : clipFor(person, 'walk'); // everybody has a walk of their own
    const f = fallen(C, dice(T.seed % 9973, this.i, 7)); this.pair = [clipFor(person, f[0]), clipFor(person, f[1])]; this.wish = null; this.wt = 0; this.wl = 0; this.turns = 0; this.scared = false; this.pin = false; this.tilt = 0; this.lay = undefined;
    this.tel = false; this.way = null; this.ws = 0; this.wx = 0; this.wz = 0; this.wait = 0; this.tripped = -1e9; this.eye = { x, y: 1.6, z }; this.eyeK = 0;
  }
  /** Take over from a passer-by in mid-movement: same walk, same foot, same height. */
  adopt(o, t) {
    const m = /^(start|stop)?(walk\w*|jog|hurryLate)$/i.exec(o.clip); if (!m) { this.clip = clipFor(this.person, o.clip); this.ct = clockAt(t - (o.phase - Math.floor(o.phase)) * clipDur(this.person, this.clip)); return; }
    const n = m[2][0].toLowerCase() + m[2].slice(1); this.gait = clipFor(this.person, /talk|squeeze|jog|hurry/i.test(n) ? 'walk' : n); this.clip = this.gait; this.ph = m[1] ? 0 : o.phase; this.v = m[1] ? .7 : n === 'jog' ? 2.2 : 1.3;
  }
  /** One of the ways to do that, not the one just seen. */
  choose(name) { const C = PEOPLE[this.person].clips, L = VARY[name], k = Math.floor(dice(this.threat.seed % 9973, this.i, ++this.turns) * L.length); for (let i = 0; i < L.length; i++) { const c = L[(k + i) % L.length]; if (c in C && c !== this.clip) return c; } return clipFor(this.person, L[0] in C ? L[0] : name === 'flee' ? 'run' : name); }
  play(name, t, again = false, rev = false) {
    let c; const key = name === 'run' && this.scared ? 'flee' : name;
    if (name === 'walk') c = this.gait; else if (name === 'fall') c = this.pair[0]; else if (name === 'dead') c = this.pair[1];
    else if (VARY[key]) { // stays with one way for a while, then changes over
      if (this.wish === key && !again && since(t, this.wt) < this.wl) return; c = this.choose(key); const d = PEOPLE[this.person].clips[c]; this.wt = t; this.wl = d.once ? (key === 'argue' ? d.dur : 1e6) : RUNS.test(c) ? (c === 'runLookBack' ? 1.3 : 2.6) : Math.max(4, d.dur || 1) * (1 + .4 * dice(this.i, this.turns));
    } else c = clipFor(this.person, name);
    this.wish = key; if (c === this.clip && !again && rev === this.rev) return; this.clip0 = this.clip; this.ct0 = this.ct; this.rev0 = this.rev; this.clip = c; this.ct = t; this.rev = rev;
  }
  phase(clip, t0, rev, t) { if (clip === this.gait || clip === 'jog') return this.ph; if (RUNS.test(clip)) return this.pr; const c = PEOPLE[this.person].clips[clip], p = Math.max(0, since(t, t0)) / (c.dur || 1); return c.once ? (rev ? 1 - Math.min(1, p) : Math.min(1, p)) : p; }
  at(t, out) {
    out.x = this.px; out.y = this.py; out.z = this.pz; out.yaw = this.ya; out.s = this.size; out.lean = this.tilt; out.hide = this.gone; out.pin = this.pin; out.clip = this.clip; out.phase = this.phase(this.clip, this.ct, this.rev, t);
    const w = this.clip0 ? smooth(since(t, this.ct) / .28) : 1; if (w < 1) { out.clip2 = this.clip0; out.phase2 = this.phase(this.clip0, this.ct0, this.rev0, t); out.mix = 1 - w; } else { out.clip2 = null; out.phase2 = 0; out.mix = 0; }
    if (this.eyeK > .05) { out.gaze = this.eye; out.gazeK = this.eyeK; }
    const tel = PHONE_CLIPS.has(this.clip); if (tel && !this.holds) { this.holds = 'phone'; this.tel = true; } else if (!tel && this.tel) { if (this.holds === 'phone') this.holds = null; this.tel = false; } // a passer-by on the telephone keeps it in the hand
  }
}

// ---------------------------------------------------------------------------------------------------------
// THE DECK. Every card: tone 'deadly' | 'grab' | 'bait' | 'life'; fit(B, me) how well it suits this moment (0 = not now);
// cast(B, T, P) puts the people in place, false = no room; run() moves them, on every client; judge() names the next phase, owner only;
// chain() may name what follows. T.rnd is seeded, so the same choices come out everywhere.

const alive = (T) => { for (const a of T.actors) if (!a.down) return true; return false; };
const far = (a, P) => Math.hypot(a.px - P.x, a.pz - P.z);
const GUN = { shots: 3, gap: .95, dmg: .5, aim: .78 };

/** Everyone who draws a gun on you moves the same way from the WINDOW on. */
function gunplay(B, T, t, dt, P, u, o = GUN, a = T.actors[0]) {
  if (!a || a.down) return; a.holds = 'pistol'; B.halt(a, dt); B.face(a, P.x, P.z, dt);
  if (T.phase === WINDOW) { a.play('aim', t); return; }
  const k = Math.floor(u / o.gap); if (k > T.k && k < o.shots) { T.k = k; a.play('fire', t, true); B.fire(T, a, P, t, o); } else if (u - T.k * o.gap > .6) a.play('aim', t);
}
/** From the WINDOW on: is it time to fire, to give up, are the shots spent? */
function gunJudge(B, T, t, me, u, wait, o = GUN) {
  const a = T.actors[0]; if (!a || a.down) return AFTER; const sight = clear(a.px, a.pz, me.x, me.z); T.blind = sight ? 0 : (T.blind || 0) + B.dt;
  if (T.phase === WINDOW) return T.blind > 3 || far(a, me) > 34 ? AFTER : u > wait && sight && B.mayStrike(t) ? STRIKE : null;
  return u > o.shots * o.gap + .4 || T.blind > 1.2 ? AFTER : null;
}
function rush(B, T, t, dt, P, list = T.actors) {
  for (const a of list) { if (a.down || a.gone) continue; const at = far(a, P) < 1.15; B.go(a, P.x, P.z, TUNE.grab.speed, dt, t, .62, at ? 'grab' : 'stand', true, at); if (at) { a.pin = true; B.face(a, P.x, P.z, dt, 9); } }
}
function grabJudge(B, T, t, me, u, list = T.actors) {
  const G = TUNE.grab; let n = 0, near = 99; for (const a of list) if (!a.down && !a.gone) { n++; near = Math.min(near, far(a, me)); }
  if (!n) { if (T.hold) B.say({ type: 'loose' }); return AFTER; }
  if (!T.hold) { if (near < G.reach) { T.hold = t; T.w0 = B.wriggle; T.need = Math.round(G.presses[B.n - 1] * (.7 + .15 * n)); B.say({ type: 'grab', key: T.key, dur: G.dur, need: T.need }); } return !T.hold && u > G.chase ? AFTER : null; }
  const k = (B.wriggle - T.w0) / T.need; B.say({ type: 'struggle', k: clamp(k, 0, 1) });
  if (k >= 1) { for (const a of list) if (!a.down) a.play('hurt', t, true); B.say({ type: 'loose' }); return AFTER; }
  if (since(t, T.hold) > G.dur) { B.take(T, t, me); return AFTER; } return null;
}
const warn = (B, T, kind, level, x, z, y = CURB + 1.5) => { if (T.own) B.say({ type: 'warn', kind, level, x, y, z, key: T.key }); };
const lure = (B, T, kind, x, z, dur) => { if (T.own) B.say({ type: 'distract', kind, x, z, dur }); };

const DECK = {
  // Shadows you through the crowd, stops when you stop, then turns to face you.
  rival: { tone: 'deadly', fit: (B) => 1 + (B.crowd > 6 ? .4 : 0),
    cast(B, T, P) { return !!B.lead(T, 'rival', P, 11, 20, 'crowd'); },
    run(B, T, t, dt, P, u) {
      const a = T.actors[0]; if (a.down) return; const f = P.speed > .6 ? 1 : 0;
      if (T.phase === COME) { const side = T.odd ? 1 : -1, c = Math.cos(P.yaw), s = Math.sin(P.yaw); T.pause = f ? 0 : (T.pause || 0) + dt; if (T.pause > .35 && far(a, P) < 13) { B.halt(a, dt); a.play('look', t); } else B.go(a, P.x + s * 8 + c * 4 * side, P.z + c * 8 - s * 4 * side, far(a, P) > 16 ? 2.9 : 1.75, dt, t, 1, 'look'); }
      else if (T.phase === TELL) { B.halt(a, dt); B.face(a, P.x, P.z, dt, 2.4); a.play('stand', t); }
      else gunplay(B, T, t, dt, P, u);
    },
    judge(B, T, t, me, u) {
      const a = T.actors[0]; if (a.down) return AFTER;
      if (T.phase === COME) return u > 26 ? AFTER : u > 5 + T.odds * 5 && far(a, me) < 15 && clear(a.px, a.pz, me.x, me.z) ? TELL : null;
      if (T.phase === TELL) return me.drawn && T.odds < .3 && B.aimedAt(a, me) ? AFTER : u > B.react(1.7) ? WINDOW : null; // some lose their nerve
      return gunJudge(B, T, t, me, u, B.react(1.45));
    },
    enter(B, T) { const a = T.actors[0]; if (T.phase === TELL) warn(B, T, 'watched', .4, a.px, a.pz); if (T.phase === WINDOW) warn(B, T, 'aim', .9, a.px, a.pz); },
    chain: (B, T) => (T.odds > .55 ? ['police', 6] : null) },

  // Someone ordinary, shouting at nobody in particular. Usually that is all it is.
  snap: { tone: 'deadly', fit: (B) => .7 + Math.min(.5, B.crowd * .05), harmless: .4,
    cast(B, T, P) { return !!B.lead(T, 'snap', P, 7, 14, 'crowd'); },
    run(B, T, t, dt, P, u) {
      const a = T.actors[0]; if (a.down) return;
      if (T.phase === COME) { B.halt(a, dt); a.ya += Math.sin(u * .9) * dt * .7; a.play('argue', t); } else if (T.phase === TELL) { B.halt(a, dt); B.face(a, P.x, P.z, dt, 1.8); a.play('stand', t); }
      else gunplay(B, T, t, dt, P, u, { shots: 4, gap: .8, dmg: .4, aim: .55 });
    },
    judge(B, T, t, me, u) {
      const a = T.actors[0]; if (a.down) return AFTER; if (T.phase === COME) return u > 6 + T.odds * 4 ? (T.bluff || far(a, me) > 20 ? AFTER : TELL) : null;
      if (T.phase === TELL) return u > B.react(1.9) ? WINDOW : null; return gunJudge(B, T, t, me, u, B.react(1.5), { shots: 4, gap: .8 });
    },
    enter(B, T) { const a = T.actors[0]; if (T.phase === COME) lure(B, T, 'quarrel', a.px, a.pz, 8); if (T.phase === TELL) warn(B, T, 'watched', .5, a.px, a.pz); if (T.phase === WINDOW) warn(B, T, 'aim', .9, a.px, a.pz); },
    chain: (B, T) => (T.k >= 0 ? ['police', 7] : null) },

  // Puts himself between you and the target, points you away, and means it.
  guard: { tone: 'deadly', fit: (B) => (B.toTarget < 20 && B.suspicion > .25 ? 1.6 : 0),
    cast(B, T, P) { const q = B.target; return Math.hypot(q.px - P.x, q.pz - P.z) < 32 && !!B.lead(T, 'suit', T.own ? { x: q.px, z: q.pz, yaw: P.yaw, id: P.id } : P, 4, 13, 'crowd'); },
    run(B, T, t, dt, P, u) {
      const a = T.actors[0]; if (a.down) return; const q = B.target, dx = P.x - q.px, dz = P.z - q.pz, l = Math.hypot(dx, dz) || 1, k = Math.min(3, l * .5);
      if (T.phase === COME) { if (B.go(a, q.px + dx / l * k, q.pz + dz / l * k, 2.7, dt, t, .5, 'stand') < .6) B.face(a, P.x, P.z, dt); } else if (T.phase === TELL) { B.halt(a, dt); B.face(a, P.x, P.z, dt); a.play('point', t); }
      else gunplay(B, T, t, dt, P, u, { shots: 3, gap: 1, dmg: .5, aim: .84 });
    },
    judge(B, T, t, me, u) {
      const a = T.actors[0]; if (a.down || B.target.dead) return AFTER; const away = B.toTarget > 18 && !me.drawn;
      if (T.phase === COME) return away && u > 3 ? AFTER : u > 2 && far(a, me) < 14 && clear(a.px, a.pz, me.x, me.z) ? TELL : u > 16 ? AFTER : null;
      if (T.phase === TELL) return away ? AFTER : u > B.react(TUNE.react.guard) && (me.drawn || B.toTarget < 9 || u > 8) ? WINDOW : null;
      return away && T.phase === WINDOW ? AFTER : gunJudge(B, T, t, me, u, B.react(1.4), { shots: 3, gap: 1 });
    },
    enter(B, T) { const a = T.actors[0]; if (T.phase === TELL) warn(B, T, 'block', .5, a.px, a.pz); if (T.phase === WINDOW) warn(B, T, 'aim', .9, a.px, a.pz); } },

  // Lower the gun, stand still, and it is over.
  police: { tone: 'deadly', fit: () => 0, // only ever as a reaction
    cast(B, T, P) { if (!B.lead(T, 'police', P, 17, 30, 'behind')) return false; if (B.n > 1 || T.odds > .5) B.extra(T, 'police', P, 1.6); return true; },
    run(B, T, t, dt, P, u) {
      T.actors.forEach((a, i) => {
        if (a.down) return; if (T.phase === COME) { a.holds = null; B.go(a, P.x + (i ? 2 : -1), P.z + (i ? 1.5 : -1), far(a, P) > 14 ? 3.9 : 2.1, dt, t, 6.5, 'stand'); }
        else if (T.phase === TELL) { a.holds = i ? null : 'pistol'; if (far(a, P) > 11) B.go(a, P.x, P.z, 3.9, dt, t, 8, 'stand'); else { B.halt(a, dt); B.face(a, P.x, P.z, dt); a.play(i ? 'point' : 'aim', t); } }
        else if (i) { B.halt(a, dt); B.face(a, P.x, P.z, dt); a.play('aim', t); a.holds = 'pistol'; } else gunplay(B, T, t, dt, P, u, { shots: 3, gap: 1.05, dmg: .42, aim: .74 }, a);
      });
    },
    judge(B, T, t, me, u) {
      if (!alive(T)) return AFTER; const a = T.actors.find((q) => !q.down), d = far(a, me); T.lost = d > 34 || !clear(a.px, a.pz, me.x, me.z) ? (T.lost || 0) + B.dt : 0; if (T.lost > 6) { B.heat *= .6; return AFTER; }
      if (T.phase === COME) { if (B.heat < .12 && u > 5) return AFTER; return d < 10 && clear(a.px, a.pz, me.x, me.z) ? TELL : u > 40 ? AFTER : null; }
      if (T.phase === TELL || T.phase === WINDOW) { T.quiet = !me.drawn && me.speed < 1.2 ? (T.quiet || 0) + B.dt : 0; if (T.quiet > 1.6) { B.heat *= .3; B.say({ type: 'cleared' }); return AFTER; } }
      if (T.phase === TELL) return u > B.react(TUNE.react.police) && d < 16 ? WINDOW : null;
      if (T.actors[0].down) return AFTER; if (T.phase === WINDOW) return gunJudge(B, T, t, me, u, B.react(1.3), { shots: 3, gap: 1.05 });
      if (u > 3.6) { T.round = (T.round || 0) + 1; return T.round < 2 ? TELL : AFTER; } return null;
    },
    enter(B, T) { const a = T.actors[0]; if (T.phase === COME) warn(B, T, 'police', .35, a.px, a.pz); if (T.phase === TELL) warn(B, T, 'order', .7, a.px, a.pz); if (T.phase === WINDOW) warn(B, T, 'aim', .95, a.px, a.pz); } },

  // A flash of glass up on a roof or in a window. Break the line or keep moving across it.
  sniper: { tone: 'deadly', fit: (B, me) => (B.crowd < 9 ? 1 : .6) + (B.stillFor > 8 ? .5 : 0) - (me.speed > 3 ? .3 : 0),
    cast(B, T, P) { if (!T.own) { T.thing = { kind: 'glint', x: T.x, y: T.f, z: T.z, k: 0 }; return true; } const p = B.perch(T, P); if (!p) return false; T.thing = { kind: 'glint', x: p[0], y: p[1], z: p[2], k: 0 }; T.x = p[0]; T.f = p[1]; T.z = p[2]; T.skip = p[3]; return true; },
    run(B, T, t, dt, P, u) {
      const g = T.thing; if (!g) return; g.k = T.phase === TELL ? smooth(u / .8) * (.65 + .35 * Math.sin(u * 2.2)) : T.phase === WINDOW ? 1 : T.phase === STRIKE ? .5 : 0;
      if (T.phase === STRIKE && Math.floor(u / 3) > T.k && u < 3.4) { T.k = Math.floor(u / 3); B.fireFrom(T, g.x, g.y, g.z, P, t, { dmg: .62, aim: 1.15, far: .003, dodge: .15 }, 'sniper', T.skip); }
    },
    judge(B, T, t, me, u) {
      const sight = clear(T.x, T.z, me.x, me.z, T.skip); T.blind = sight ? 0 : (T.blind || 0) + B.dt; if (T.phase === COME) return u > .5 ? TELL : null; if (T.blind > 3.5) return AFTER;
      if (T.phase === TELL) return u > B.react(2.7) ? WINDOW : null; if (T.phase === WINDOW) return u > B.react(1.5) && sight && B.mayStrike(t) ? STRIKE : null; return u > 3.5 ? AFTER : null;
    },
    enter(B, T) { if (T.phase === TELL) warn(B, T, 'glint', .5, T.x, T.z, T.f); if (T.phase === WINDOW) warn(B, T, 'laser', .95, T.x, T.z, T.f); if (T.phase === AFTER) T.thing = null; } },

  // A car that slows down for no reason, with its window going down.
  driveby: { tone: 'deadly', fit: (B, me) => B.streetFit(me) * 1.1,
    cast(B, T, P) { return B.car(T, 'sedan', P); },
    run(B, T, t, dt, P, u) {
      const c = T.cars[0], d = Math.hypot(c.x - P.x, c.z - P.z); c.window = clamp(c.window + (T.phase === AFTER ? -dt : T.phase >= TELL ? dt * .8 : 0), 0, 1); B.roll(T, c, T.phase === COME ? 9 : T.phase === AFTER ? 13 : 3.6, dt, t);
      if (T.phase === STRIKE) { const k = Math.floor(u / .5); if (k > T.k && k < 4 && d < 26) { T.k = k; B.fireFrom(T, c.x, 1.25, c.z, P, t, { dmg: .36, aim: .56 }, 'car'); } }
    },
    judge(B, T, t, me, u) {
      const c = T.cars[0], d = Math.hypot(c.x - me.x, c.z - me.z), past = (c.x - me.x) * c.dir > 9; if (T.phase === COME) return u > 50 || past ? AFTER : d < 27 ? TELL : null;
      if (d > 32 || past) return AFTER; if (T.phase === TELL) return u > B.react(2) ? WINDOW : null; if (T.phase === WINDOW) return u > B.react(1.2) && d < 18 && clear(c.x, c.z, me.x, me.z) && B.mayStrike(t) ? STRIKE : null; return u > 2.2 ? AFTER : null;
    },
    enter(B, T) { const c = T.cars[0]; if (T.phase === TELL) warn(B, T, 'car', .55, c.x, c.z); if (T.phase === WINDOW) warn(B, T, 'aim', .9, c.x, c.z); },
    chain: (B, T) => (T.k >= 0 && T.odds > .6 ? ['police', 8] : null) },

  // The engine howls, the nose swings round, then it comes straight over the kerb along one line. Step off the line.
  taxi: { tone: 'deadly', fit: (B, me) => B.streetFit(me) * (isRoad(me.x, me.z) ? .4 : 1),
    cast(B, T, P) { return B.car(T, 'taxi', P); },
    run(B, T, t, dt, P, u) {
      const c = T.cars[0]; if (T.phase === COME) { B.roll(T, c, 9.5, dt, t); return; } c.y += (groundY(c.x, c.z) - c.y) * Math.min(1, dt * 12); if (T.phase === AFTER) { if (T.path) c.v = Math.max(0, c.v - 14 * dt); return; }
      if (T.phase === TELL) { c.v = Math.max(0, c.v - 9 * dt); c.x += Math.sin(c.yaw) * c.v * dt; c.z += Math.cos(c.yaw) * c.v * dt; c.yaw += clamp(turnTo(c.yaw, Math.atan2(P.x - c.x, P.z - c.z)), -1.1 * dt, 1.1 * dt); return; }
      if (!T.path) { T.path = B.line(c, P); B.dodge(t, T.path); } const p = T.path;
      if (T.phase === WINDOW) { c.yaw += turnTo(c.yaw, Math.atan2(p.dx, p.dz)) * Math.min(1, dt * 5); return; }
      const left = p.L - p.s; c.v = Math.min(c.v + 13 * dt, 15, Math.sqrt(Math.max(0, 2 * 17 * left)) + .2); p.s = Math.min(p.L, p.s + c.v * dt); c.x = p.x + p.dx * p.s; c.z = p.z + p.dz * p.s;
    },
    judge(B, T, t, me, u) {
      const c = T.cars[0], d = Math.hypot(c.x - me.x, c.z - me.z); if (T.phase === COME) return u > 50 || (c.x - me.x) * c.dir > 6 ? AFTER : d < 23 && d > 9 && !inAve(c.x) && clear(c.x, c.z, me.x, me.z) ? TELL : null;
      if (T.phase === TELL) return d > 30 ? AFTER : u > B.react(1.7) ? WINDOW : null; const p = T.path; if (!p) return null; if (p.L < 5) return AFTER; if (T.phase === WINDOW) return u > B.react(1) && B.mayStrike(t) ? STRIKE : null;
      const ax = me.x - c.x, az = me.z - c.z, along = ax * p.dx + az * p.dz, side = ax * -p.dz + az * p.dx;
      if (!T.hit && c.v > 4 && Math.abs(side) < 1.25 && along > -2.3 && along < 2.7) { T.hit = true; const s = side < 0 ? -1 : 1; B.harm(.7, c.x, c.z, 'taxi', t, -p.dz * s * .8 + p.dx * .6, p.dx * s * .8 + p.dz * .6); }
      return p.s >= p.L - .05 || u > 5 ? AFTER : null;
    },
    enter(B, T) { const c = T.cars[0]; if (T.phase === TELL) warn(B, T, 'taxi', .6, c.x, c.z); if (T.phase === WINDOW) warn(B, T, 'taxi', 1, c.x, c.z); },
    chain: (B, T) => (T.odds > .5 ? ['staged', 9] : null) },

  // Two others settle something between them, and you are standing in the middle.
  crossfire: { tone: 'deadly', fit: (B) => .8 + (B.crowd > 4 ? .2 : 0),
    cast(B, T, P) { const a = B.lead(T, 'tough', P, 8, 15, 'crowd'); if (!a) return false; const l = far(a, P) || 1, x = P.x - (a.px - P.x) / l * 9, z = P.z - (a.pz - P.z) / l * 9; const q = B.near(x, z, 5) || (B.standable(x, z) && (!T.own || !B.seen(x, z)) ? { x, z } : null); if (!q) { B.undo(T); return false; } B.add(T, 'suit', q.w ? q.w.person : dress('suit', T.rnd, B.target.person), q.x, q.z, 0, q.w); return true; },
    run(B, T, t, dt, P, u) {
      const [a, b] = T.actors; if (!b) return; for (const [m, o] of [[a, b], [b, a]]) { if (m.down !== null) continue; B.halt(m, dt); if (T.phase > COME) B.face(m, o.px, o.pz, dt); if (T.phase !== STRIKE || since(t, m.ct) > .6) m.play(T.phase === COME ? 'look' : T.phase === TELL ? (m === a ? 'point' : 'argue') : 'aim', t); m.holds = T.phase >= WINDOW ? 'pistol' : null; }
      if (T.phase === STRIKE) { const k = Math.floor(u / .7); if (k > T.k && k < 6) { T.k = k; const m = k % 2 ? b : a, o = k % 2 ? a : b; if (!m.down) { m.play('fire', t, true); B.stray(T, m, o, P, t); } if (k === 5 && !o.down) B.drop(o, t); } }
    },
    judge(B, T, t, me, u) { const n = T.actors.filter((a) => !a.down).length; if (n < 2) return AFTER; if (T.phase === COME) return u > 3 ? TELL : null; if (T.phase === TELL) return u > B.react(2.5) ? WINDOW : null; if (T.phase === WINDOW) return u > B.react(1.5) && B.mayStrike(t) ? STRIKE : null; return u > 4.6 ? AFTER : null; },
    enter(B, T) { const [a, b] = T.actors; if (!b) return; if (T.phase === TELL) warn(B, T, 'quarrel', .4, a.px, a.pz); if (T.phase === WINDOW && T.own) B.say({ type: 'warn', kind: 'line', level: .85, x: a.px, y: CURB + 1.4, z: a.pz, x2: b.px, z2: b.pz, key: T.key }); },
    chain: () => ['police', 9] },

  // Sets a bag down beside you and is suddenly in a hurry. Sometimes it is just a delivery.
  courier: { tone: 'deadly', fit: (B) => .9 + (B.stillFor > 5 ? .4 : 0), harmless: .4,
    cast(B, T, P) { const a = B.lead(T, 'courier', P, 13, 24, 'behind'); if (a) a.holds = 'bag'; return !!a; },
    run(B, T, t, dt, P, u) {
      const a = T.actors[0];
      if (T.phase === COME) { if (!a.down && B.go(a, P.x, P.z, far(a, P) > 9 ? 2.9 : 1.6, dt, t, 2.6, 'look') < 2.8) B.face(a, P.x, P.z, dt); }
      else { if (!T.thing && T.phase < AFTER && !T.bluff) { T.thing = { kind: 'bag', x: a.px + Math.sin(a.ya) * .5, y: groundY(a.px, a.pz), z: a.pz + Math.cos(a.ya) * .5, k: 0 }; a.holds = null; } if (!a.down) B.flee(T, a, P, dt, t, T.phase === TELL && u < 1.5 ? 1.6 : 4.2); if (T.thing) T.thing.k = clamp((T.phase - 1 + Math.min(1, u / 3)) / 2, 0, 1); }
      if (T.phase === STRIKE && T.k < 0) { T.k = 0; const g = T.thing; T.thing = null; if (g) { B.say({ type: 'blast', x: g.x, z: g.z, r: 6 }); B.startle(t, g.x, g.z, 34); if (T.own) { const d = Math.hypot(P.x - g.x, P.z - g.z); if (d < 6 && clear(g.x, g.z, P.x, P.z)) B.harm(.85 * (1 - d / 7.5), g.x, g.z, 'bag', t, (P.x - g.x) / (d || 1), (P.z - g.z) / (d || 1)); } } }
    },
    judge(B, T, t, me, u) { const a = T.actors[0]; if (T.phase === COME) return a.down || u > 24 ? AFTER : far(a, me) < 3.2 && u > 2 ? (T.bluff ? AFTER : TELL) : null; if (T.phase === TELL) return u > B.react(2.6) ? WINDOW : null; if (T.phase === WINDOW) return u > B.react(2.2) && B.mayStrike(t) ? STRIKE : null; return u > .6 ? AFTER : null; },
    enter(B, T) { const g = T.thing || T.actors[0], x = g.px ?? g.x, z = g.pz ?? g.z; if (T.phase === COME) lure(B, T, 'courier', x, z, 6); if (T.phase === TELL) warn(B, T, 'bag', .5, x, z, CURB + .2); if (T.phase === WINDOW) warn(B, T, 'bag', 1, x, z, CURB + .2); if (T.phase === AFTER) T.thing = null; },
    chain: (B, T) => (T.k >= 0 ? ['police', 10] : null) },

  // "Would you take our picture?" Watch who is walking up behind you.
  photo: { tone: 'grab', fit: (B, me) => (me.speed < 2.6 ? 1 : .4), harmless: .45,
    cast(B, T, P) { const a = B.lead(T, 'tourist', P, 7, 15, 'crowd'); if (!a) return false; a.holds = 'phone'; if (!T.bluff) { B.extra(T, 'grabber', P, 0, true); B.extra(T, 'grabber', P, 0, true); if (T.actors.length < 2) T.bluff = true; } return true; },
    run(B, T, t, dt, P, u) {
      const a = T.actors[0], team = T.actors.slice(1);
      if (T.phase === STRIKE) { rush(B, T, t, dt, P, team); if (!a.down) B.flee(T, a, P, dt, t, 1.6); return; }
      if (!a.down) { if (T.phase === COME) { if (B.go(a, P.x, P.z, 1.8, dt, t, 2, 'film') < 2.2) B.face(a, P.x, P.z, dt); } else { B.halt(a, dt); B.face(a, P.x, P.z, dt); a.play(T.phase === TELL && u % 7 < 3.5 ? 'point' : 'film', t); } }
      team.forEach((m, i) => { if (!m.down) B.go(m, P.x + (i ? 1.2 : -1.2), P.z, far(m, P) > 12 ? 2.6 : T.phase === COME ? 1.5 : 1.7, dt, t, T.phase === COME ? 8 : 3.4, 'look'); });
    },
    judge(B, T, t, me, u) {
      const a = T.actors[0], team = T.actors.slice(1), left = team.some((m) => !m.down); if (T.phase === COME) return a.down || u > 16 ? AFTER : far(a, me) < 2.7 ? TELL : null;
      if (T.phase === TELL) return T.bluff ? (u > 7 || far(a, me) > 6 ? AFTER : null) : !left || far(a, me) > 14 ? AFTER : u > B.react(2.4) && team.some((m) => !m.down && far(m, me) < 7) ? WINDOW : u > 14 ? AFTER : null;
      if (T.phase === WINDOW) return u > B.react(1.3) && B.mayStrike(t) ? STRIKE : null; return grabJudge(B, T, t, me, u, team);
    },
    enter(B, T) { const a = T.actors[0], m = T.actors[1]; if (T.phase === TELL) lure(B, T, 'photo', a.px, a.pz, 7); if (T.phase === WINDOW && m) warn(B, T, 'behind', .85, m.px, m.pz); } },

  // Someone goes down right in front of you and a passer-by waves you over.
  staged: { tone: 'grab', fit: (B, me) => (me.speed > .8 ? 1 : .5), harmless: .3,
    cast(B, T, P) { const a = B.lead(T, 'fallen', P, 8, 16, 'crowd'); if (!a) return false; B.extra(T, 'helper', P, 1.7); return T.actors.length > 1 || (B.undo(T), false); },
    run(B, T, t, dt, P, u) {
      const [a, b] = T.actors; if (T.phase === STRIKE) { rush(B, T, t, dt, P); return; }
      if (!a.down) { B.halt(a, dt); if (T.phase === WINDOW) a.play('fall', t, false, true); else if (T.phase === TELL) { a.play(u < clipDur(a.person, a.pair[0]) ? 'fall' : 'dead', t); a.pin = u > .8; } else a.play('hurt', t); }
      if (b && !b.down) { if (T.phase === COME) B.go(b, a.px + 1, a.pz + .6, 2.4, dt, t, .8, 'look'); else { B.halt(b, dt); B.face(b, u % 5 < 2.8 ? P.x : a.px, u % 5 < 2.8 ? P.z : a.pz, dt); b.play(u % 5 < 2.8 ? 'point' : 'cower', t); } }
    },
    judge(B, T, t, me, u) {
      if (!alive(T)) return AFTER; const a = T.actors[0]; if (T.phase === COME) return u > 1.2 ? TELL : null; if (T.phase === TELL) return u > 15 || far(a, me) > 26 ? AFTER : u > 2.5 && far(a, me) < 3.4 ? (T.bluff ? null : WINDOW) : null;
      if (T.phase === WINDOW) return far(a, me) > 9 ? AFTER : u > B.react(1.35) && B.mayStrike(t) ? STRIKE : null; return grabJudge(B, T, t, me, u);
    },
    enter(B, T) { const a = T.actors[0]; if (T.phase === TELL) lure(B, T, 'accident', a.px, a.pz, 12); if (T.phase === WINDOW) warn(B, T, 'behind', .85, a.px, a.pz); if (T.phase === AFTER && !a.down && !T.hold && a.pair.includes(a.clip)) T.rise = true; } },

  // A costume that wants a hug, and will not leave.
  costume: { tone: 'grab', fit: (B) => .8 + (B.crowd > 7 ? .4 : 0), harmless: .55,
    cast(B, T, P) { const a = B.lead(T, 'costume', P, 12, 24, 'behind'); if (a && !T.bluff) B.extra(T, 'grabber', P, 0, true); return !!a; },
    run(B, T, t, dt, P, u) {
      if (T.phase === STRIKE) { rush(B, T, t, dt, P); return; } const [a, b] = T.actors, d = far(a, P);
      if (!a.down) { if (T.phase === WINDOW) { B.halt(a, dt); B.face(a, P.x, P.z, dt); a.play('grab', t); } else if (T.phase === COME && u % 6 < 1.8 && d > 6) { B.halt(a, dt); B.face(a, P.x, P.z, dt); a.play('dance', t); } else { B.go(a, P.x, P.z, d > 9 ? 2.6 : 1.7, dt, t, 1.9, 'dance'); if (d < 2.2) B.face(a, P.x, P.z, dt); } }
      if (b && !b.down) B.go(b, P.x + 1, P.z + 1, 1.7, dt, t, T.phase === WINDOW ? 3 : 7, 'look');
    },
    judge(B, T, t, me, u) { const a = T.actors[0]; if (T.phase === STRIKE) return grabJudge(B, T, t, me, u); if (a.down) return AFTER; const d = far(a, me); if (T.phase === COME) return u > 26 ? AFTER : d < 3 ? TELL : null; if (T.phase === TELL) return d > 12 || (T.bluff && u > 9) ? AFTER : !T.bluff && u > B.react(4.5) && d < 3 ? WINDOW : u > 18 ? AFTER : null; return d > 6 ? AFTER : u > B.react(1.3) && B.mayStrike(t) ? STRIKE : null; },
    enter(B, T) { const a = T.actors[0]; if (T.phase === COME || T.phase === TELL) lure(B, T, 'costume', a.px, a.pz, 8); if (T.phase === WINDOW) warn(B, T, 'behind', .85, a.px, a.pz); } },

  // Two people who keep taking the same corners as you, waiting for a quiet spot.
  tail: { tone: 'grab', fit: (B) => (B.alone ? 1.7 : .55),
    cast(B, T, P) { if (!B.lead(T, 'tough', P, 14, 22, 'behind')) return false; B.extra(T, 'tough', P, 1.4); return true; },
    run(B, T, t, dt, P, u) {
      if (T.phase === STRIKE) { rush(B, T, t, dt, P); return; } const c = Math.cos(P.yaw), s = Math.sin(P.yaw);
      T.actors.forEach((a, i) => { if (a.down) return; const k = i ? 1 : -1, w = T.phase === COME ? 1.1 : 4, b = T.phase === COME ? 11 : 4.5; const d = B.go(a, P.x + s * b + c * w * k, P.z + c * b - s * w * k, far(a, P) > 15 ? 3 : 1.9, dt, t, .8, 'look'); if (d < 1 && T.phase > COME) B.face(a, P.x, P.z, dt); });
    },
    judge(B, T, t, me, u) { if (!alive(T)) return AFTER; const a = T.actors.find((q) => !q.down), d = far(a, me); if (T.phase === COME) return u > 38 ? AFTER : u > 6 && d < 15 && (B.alone || u > 24 && T.odds > .5) ? TELL : null; if (d > 22) return AFTER; if (T.phase === TELL) return u > B.react(2.4) ? WINDOW : null; if (T.phase === WINDOW) return B.crowd > 9 && !B.alone && u < 2 ? AFTER : u > B.react(1.3) && d < 9 && B.mayStrike(t) ? STRIKE : u > 9 ? AFTER : null; return grabJudge(B, T, t, me, u); },
    enter(B, T) { const a = T.actors[0]; if (T.phase === TELL) warn(B, T, 'watched', .45, a.px, a.pz); if (T.phase === WINDOW) warn(B, T, 'behind', .85, a.px, a.pz); } },

  // A van pulls up alongside; the door is already sliding.
  vangrab: { tone: 'grab', fit: (B, me) => B.streetFit(me) * 1.3,
    cast(B, T, P) { return B.car(T, 'van', P); },
    run(B, T, t, dt, P, u) {
      const c = T.cars[0]; c.door = clamp(c.door + (T.phase === TELL && c.v < 1.2 || T.phase === WINDOW || T.phase === STRIKE || (T.phase === AFTER && u < 4 && T.actors.length) ? dt * 1.1 : -dt * 1.4), 0, 1);
      if (T.phase === COME) { T.stopX = P.x - c.dir * 1.5; B.roll(T, c, 9, dt, t, T.stopX); return; } if (T.phase === TELL || T.phase === WINDOW || T.phase === STRIKE) B.roll(T, c, 5, dt, t, T.stopX ?? c.x);
      const side = P.z > c.z ? 1 : -1;
      if (T.phase >= WINDOW && T.phase < AFTER && !T.out) { T.out = true; for (let i = 0; i < 2; i++) B.add(T, 'grabber', dress('tough', T.rnd, B.target.person), c.x + (i ? .5 : -.4), c.z + side * (1.35 + i * .5), side > 0 ? 0 : Math.PI); }
      if (T.phase === WINDOW) for (const a of T.actors) { if (!a.down) { B.halt(a, dt); B.face(a, P.x, P.z, dt); a.play('stand', t); } }
      if (T.phase === STRIKE) rush(B, T, t, dt, P);
      if (T.phase === AFTER) { let wait = false; for (const a of T.actors) if (!a.down && !a.gone) { if (u > 9 || B.go(a, c.x, c.z + side * 1.3, 4, dt, t, .3, 'stand', true) < .7) a.gone = true; else wait = true; } if (!wait && c.door < .3) B.roll(T, c, 13, dt, t); }
    },
    judge(B, T, t, me, u) {
      const c = T.cars[0], d = Math.hypot(c.x - me.x, c.z - me.z); if (T.phase === COME) return u > 50 || (c.x - me.x) * c.dir > 12 || Math.abs(me.z - c.sz) > 16 ? AFTER : d < 15 ? TELL : null; if (T.phase < STRIKE && d > 17) return AFTER;
      if (T.phase === TELL) return u > B.react(2) && c.door > .8 ? WINDOW : u > 9 ? AFTER : null; if (T.phase === WINDOW) return u > B.react(1.1) && B.mayStrike(t) ? STRIKE : null; return grabJudge(B, T, t, me, u);
    },
    enter(B, T) { const c = T.cars[0]; if (T.phase === TELL) warn(B, T, 'van', .6, c.x, c.z); if (T.phase === WINDOW) warn(B, T, 'van', .9, c.x, c.z); } },

  // Sits against the wall, looks at you a moment too long, and makes a call.
  beggar: { tone: 'bait', fit: () => 1, harmless: .5,
    cast(B, T, P) { if (T.own && !B.byWall(T, P)) return false; const a = B.lead(T, 'beggar', P, 0, 0, 'placed'); if (a) a.ya = T.f; return !!a; },
    run(B, T, t, dt, P, u) { const a = T.actors[0]; if (a.down) return; B.halt(a, dt); if (T.phase === COME) { a.play('sit', t); a.pin = a.clip === 'sit'; } else if (T.phase < AFTER) { B.face(a, P.x, P.z, dt, 2); a.play('phone', t); a.holds = 'phone'; } },
    judge(B, T, t, me, u) { const a = T.actors[0]; if (a.down) return AFTER; if (T.phase === COME) return u > 45 ? AFTER : u > 2 && far(a, me) < 7 && !T.bluff ? TELL : null; if (me.drawn && B.aimedAt(a, me)) { T.scared = true; return AFTER; } if (u > 4.5) { T.called = true; return AFTER; } return null; },
    enter(B, T) { const a = T.actors[0]; if (T.phase === TELL) warn(B, T, 'watched', .3, a.px, a.pz); },
    chain: (B, T) => (T.called ? [T.odds < .34 ? 'vangrab' : T.odds < .67 ? 'tail' : 'rival', 8 + T.odds * 6] : null) },

  // Saw the gun. Backs off, takes out a phone. Put it away in time and the call is never made.
  witness: { tone: 'bait', fit: () => 0,
    cast(B, T, P) { return !!B.lead(T, 'witness', P, 5, 12, 'crowd'); },
    run(B, T, t, dt, P, u) { const a = T.actors[0]; if (a.down) return; if (T.phase === COME) { if (u < 1) { B.halt(a, dt); B.face(a, P.x, P.z, dt); a.play('handsUp', t); } else B.flee(T, a, P, dt, t, 3.6); } else if (T.phase === TELL) { B.halt(a, dt); a.play('phone', t); a.holds = 'phone'; } },
    judge(B, T, t, me, u) { const a = T.actors[0]; if (a.down) return AFTER; if (T.phase === COME) return u > 3.4 ? TELL : null; T.quiet = me.drawn ? 0 : (T.quiet || 0) + B.dt; if (T.quiet > 2.5) return AFTER; if (u > 5.5) { T.called = true; return AFTER; } return null; },
    enter(B, T) { const a = T.actors[0]; if (T.phase === TELL) warn(B, T, 'police', .25, a.px, a.pz); },
    chain: (B, T) => (T.called ? ['police', 5] : null) },

  // Harmless on their own. They hold your eye while something else happens.
  filmer: { tone: 'life', fit: (B, me) => (me.drawn || me.speed > 4 ? 1.6 : .8),
    cast(B, T, P) { const a = B.lead(T, 'tourist', P, 5, 12, 'crowd'); if (a) a.holds = 'phone'; return !!a; },
    run(B, T, t, dt, P, u) { const a = T.actors[0]; if (a.down) return; B.halt(a, dt); B.face(a, P.x, P.z, dt, 2.2); a.play('film', t); }, judge(B, T, t, me, u) { return u > 6 + T.odds * 4 || far(T.actors[0], me) > 20 ? AFTER : null; },
    enter(B, T) { const a = T.actors[0]; if (T.phase === COME) lure(B, T, 'film', a.px, a.pz, 7); } },
  quarrel: { tone: 'life', fit: (B) => (B.crowd > 4 ? 1 : .3),
    cast(B, T, P) { const a = B.lead(T, 'passer', P, 7, 15, 'crowd'); if (!a) return false; const b = B.near(a.px, a.pz, 4.5); if (b) B.add(T, 'passer', b.w.person, b.x, b.z, 0, b.w); return true; },
    run(B, T, t, dt, P, u) { const [a, b] = T.actors; if (a.down) return; if (b && !b.down) { B.go(b, a.px, a.pz, 1.5, dt, t, .95, u % 4 < 2.2 ? 'argue' : 'stand'); if (far(b, { x: a.px, z: a.pz }) < 1.4) B.face(b, a.px, a.pz, dt); B.face(a, b.px, b.pz, dt); } B.halt(a, dt); a.play(u % 4 < 2.2 && b ? 'look' : 'argue', t); },
    judge(B, T, t, me, u) { return u > 9 + T.odds * 5 || !alive(T) ? AFTER : null; }, enter(B, T) { const a = T.actors[0]; if (T.phase === COME) lure(B, T, 'quarrel', a.px, a.pz, 9); } },
  dancer: { tone: 'life', fit: (B) => (B.crowd > 5 ? .8 : .2),
    cast(B, T, P) { return !!B.lead(T, 'passer', P, 6, 14, 'crowd'); }, run(B, T, t, dt) { const a = T.actors[0]; if (a.down) return; B.halt(a, dt); a.play('dance', t); }, judge: (B, T, t, me, u) => (u > 10 + T.odds * 8 ? AFTER : null),
    enter(B, T) { const a = T.actors[0]; if (T.phase === COME) lure(B, T, 'dance', a.px, a.pz, 9); } },
  hurry: { tone: 'life', fit: () => .7, // someone sprints past, close enough to turn your head
    cast(B, T, P) { return !!B.lead(T, 'passer', P, 14, 24, 'behind'); },
    run(B, T, t, dt, P) { const a = T.actors[0]; if (a.down) return; const f = T.goal2 || (T.goal2 = [P.x - Math.sin(P.yaw) * 26 + Math.cos(P.yaw) * 1.4, P.z - Math.cos(P.yaw) * 26 - Math.sin(P.yaw) * 1.4]); T.left = B.go(a, f[0], f[1], 4.6, dt, t, .6, 'look'); },
    judge: (B, T, t, me, u) => (u > 11 || (T.left < 1.5 && u > 1) ? AFTER : null), enter(B, T) { const a = T.actors[0]; if (T.phase === COME) lure(B, T, 'runner', a.px, a.pz, 5); } },
};
// What likes to happen together: while the first holds your attention, the second may follow.
const PAIRS = { photo: ['sniper', 'driveby'], staged: ['taxi', 'driveby'], costume: ['rival', 'courier'], courier: ['tail', 'rival'], crossfire: ['sniper'], snap: ['rival'], tail: ['vangrab'], rival: ['rival', 'sniper'], quarrel: ['courier'], filmer: ['tail'] };
const deadly = (T) => DECK[T.id].tone === 'deadly' || DECK[T.id].tone === 'grab';

// ---------------------------------------------------------------------------------------------------------
// THE BRAIN

export class Brain {
  constructor({ seed, round = 0, walkers, happenings = null, solo = true, collide = null, movers = null }) {
    this.hide = hideoutOf(seed, round); // the bunker of this game
    this.seed = hash(seed, round); this.walkers = walkers; this.happenings = happenings; this.solo = solo; this.movers = movers;
    if (collide) this.collide = collide; else { this.collide = new Collide(); for (const b of Object.values(BUILDINGS)) this.collide.poly(b.poly); }
    this.grid = walkGrid(this.collide); this.grid.reset(); this.shy = new Map(); this.pose = null; this.target = new Target(this.seed, pickTarget(seed, round)); this.target.grid = this.grid; this.id = null; this.n = 1; this.dt = 0; this.rnd = null;
    this.threats = []; this.intents = []; this.out = []; this.wait = []; this.over = new Set(); this.freedAt = new Map(); this.fails = 0; this.dealt = 0; this.players = []; this.queue = []; this.heard = new Map(); this.captives = new Map(); this.bends = new Map(); this.changed = []; this.recent = [];
    this.stage = 'calm'; this.stageT = null; this.stageLen = 0; this.pressure = 0; this.tension = 0; this.heat = 0; this.hp = 1; this.begun = null; this.nextLife = 0; this.count = 0;
    this.lastHurt = null; this.lastStrike = null; this.vx = 0; this.vz = 0; this.ox = null; this.oz = null; this.wriggle = 0; this.crowd = 0; this.alone = false; this.stillFor = 0; this.toTarget = 99; this.suspicion = 0; this.noticed = false; this.cool = {}; this.senseT = 0; this.incidents = new Map(); this.told = new Map();
    this.mood = { stage: 'calm', tension: 0, heat: 0, hp: 1 }; this.p = { x: 0, z: 0 }; this.o = {}; this.bag = []; this.wonT = 0;
    this.clearOutfit(); if (happenings && happenings.reserve) happenings.reserve(this.target.person);
  }
  say(i) { this.out.push(i); } // also between ticks (shots, events from others): everything goes out with the next tick
  share(...e) { this.out.push({ type: 'share', e }); }
  react(s) { return s * TUNE.fair.react[this.n - 1]; }

  /** Nobody else in the crowd wears the target's clothes, and the walker whose route the target follows steps aside. */
  clearOutfit() {
    const kind = this.target.person, same = kinds().filter((k) => k !== kind && baseOf(k) === baseOf(kind)); let i = 0; const a = {}, b = {}, times = [100, 1000];
    for (const w of this.walkers) {
      let twin = baseOf(w.person) === baseOf(this.target.base.person); for (const t of times) { if (!twin) break; a.hide = b.hide = false; w.at(t, a); this.target.base.at(t, b); if (Math.hypot(a.x - b.x, a.z - b.z) > .3) twin = false; }
      if (twin) this.bend(w, { mode: 'gone', keep: true });
      if (w.person === kind && same.length) { this.changed.push([w, w.person]); w.person = same[i++ % same.length]; }
    }
  }
  dispose() { for (const w of this.bends.keys()) w.over = null; this.bends.clear(); for (const [w, k] of this.changed) w.person = k; this.changed.length = 0; this.threats.length = 0; }

  // ---- the crowd reacts -------------------------------------------------------------------------------
  bend(w, b) { this.bends.set(w, b); w.over = (t, out) => this.warp(w, b, t, out); }
  unbend(w) { this.bends.delete(w); w.over = null; }
  warp(w, b, t, out) {
    if (b.mode === 'gone') { out.hide = true; return true; }
    const u = since(t, b.t0), C = PEOPLE[w.person].clips;
    if (b.mode === 'fell') {
      w.at(b.t0, out); w.holds = null; if (!b.pair) { const f = fallen(C, dice(b.x, b.z, b.t0)); b.pair = [clipFor(w.person, f[0]), clipFor(w.person, f[1])]; b.lay = layDown(this.grid, b.x, b.z, out.yaw, b.pair[0]); }
      out.x = b.x; out.z = b.z; out.y = groundY(b.x, b.z); const [f, e] = b.pair, d = clipDur(w.person, f); out.clip2 = null; out.mix = 0; out.hide = false; out.gazeK = 0; out.pin = u > d * .6; out.yaw += turnTo(out.yaw, b.lay) * smooth(u / d);
      if (u < d || e === f) { out.clip = f; out.phase = clamp(u / d, 0, 1); } else { out.clip = e; out.phase = (u - d) / clipDur(w.person, e); } return true;
    }
    if (u <= 0) return false;
    if (b.mode === 'dodge') { if (u > 5.5) { this.unbend(w); return false; } const k = smooth(u / .6) * (1 - smooth((u - 3) / 2.4)) * b.amp; out.x += b.nx * k; out.z += b.nz * k; out.pin = false; if ('jumpBack' in C && u < C.jumpBack.dur) { out.clip2 = 'jumpBack'; out.phase2 = u / C.jumpBack.dur; out.mix = smooth(u / .12) * smooth((C.jumpBack.dur - u) / .25); } return true; }
    if (b.mode === 'bump') { // a shoulder in the way: they sway, look after whoever that was, and some say what they think of it
      const c = b.clip in C ? b.clip : null, d = c ? C[c].dur : .3; if (u > d + b.stare) { if (b.cross) this.bend(w, { mode: 'startle', t0: clockAt(t), hold: 1.9, clip: 'angryArms' in C ? 'angryArms' : clipFor(w.person, 'argue'), turn: true, x: b.eye.x, z: b.eye.z, eye: b.eye }); else this.unbend(w); return false; }
      if (c && u < d) { out.clip2 = c; out.phase2 = u / d; out.mix = smooth(u / .1) * smooth((d - u) / .22); } out.gaze = b.eye; out.gazeK = .9 * smooth(u / .3) * smooth((d + b.stare - u) / .4); return true;
    }
    if (b.mode === 'tour') { // off on their own feet, somewhere safer, and back into the rhythm of the city
      if (!b.tour) { const y = out.y; b.tour = this.excursion(w, b, out); out.y = y; if (!b.tour) { b.mode = 'startle'; b.clip = kin(C, clipFor(w.person, 'cower'), b.r); b.turn = false; } }
      if (b.tour) {
        const T = b.tour.T, c = out.clip, p = out.phase, y = out.yaw; if (u >= T && !b.open) { this.unbend(w); return false; } if (b.open && u >= T) b.back = true; b.tour.at(u, out); w.holds = PHONE_CLIPS.has(out.clip) ? 'phone' : null;
        const k = u < .3 ? 1 - smooth(u / .3) : b.open ? 0 : 1 - smooth((T - u) / .45); if (k > 0) { out.clip2 = c; out.phase2 = p; out.mix = k; out.yaw += turnTo(out.yaw, y) * k; } return true;
      }
    }
    // Freeze, then hurry along the own route until back in step with the clock. Nothing jumps and nobody leaves the pavement.
    const lag = ramp(u, .3) - 1.85 * ramp(u - b.hold, .5); if (lag <= 0) { if (u > b.hold) this.unbend(w); return false; }
    w.at(clockAt(t - lag), out); const m = b.amp ? b.amp * smooth(u / 1.5) * (1 - smooth((u - b.hold - .2) / 1.5)) : 0; if (m) { out.x += b.nx * m; out.z += b.nz * m; } const k = smooth(u / .35) * (1 - smooth((u - b.hold) / .45)); if (k <= 0) return true;
    const c = clipFor(w.person, b.clip), d = clipDur(w.person, c); out.clip2 = c; out.phase2 = C[c].once ? Math.min(.999, u / d) : u / d; out.mix = k; if (k > .1) out.pin = false; if (k > .5 && PHONE_CLIPS.has(c)) w.holds = 'phone'; else if (k > .3) w.holds = null;
    if (b.turn) out.yaw += turnTo(out.yaw, Math.atan2(b.x - out.x, b.z - out.z)) * k; if (b.eye) { out.gaze = b.eye; out.gazeK = k * .9; }
    if (b.amp) { // a few steps backwards, eyes on the thing they back away from
      const g = clipFor(w.person, 'walk'), q = -m / strideOf(w.person, g);
      if (u < .25) { out.clip2 = g; out.phase2 = q; out.mix = smooth(u / .25); } else if (u < 1.35) { out.clip = g; out.phase = q; out.mix = smooth((u - .85) / .45); }
    } return true;
  }
  /** A way to somewhere safer, a while of looking back, and the way home to where the own route has got to by then. */
  excursion(w, b, o) {
    const C = PEOPLE[w.person].clips, G = this.grid, f = G.flight(o.x, o.z, b.x, b.z, 8 + b.r * 12, b.trait); if (!f || f.len < 3) return null; const q = new Tour(w.person, o.x, o.z, o.yaw, o.s || 1), n = b.r * 5 % 1;
    if (n < .45 && 'startle' in C) q.stay(kin(C, 'startle', n * 2.2), .5); if (n > .85 && 'trip' in C && f.len > 7) { const m = f.len * .5, a = {}, h = f.at(m, a); q.go(G.round([[o.x, o.z], ...f.pts.filter((_, i) => i && f.cum[i] < m - .3), [h.x, h.z]]), 3.6 + b.r, kin(C, 'runPanic', b.trait), true).stay('trip', .5); const g = G.route(q.x, q.z, ...f.pts[f.pts.length - 1]); if (g) q.go(g, 3.2 + b.r, kin(C, 'runPanic', n)); }
    else q.go(f, 3.5 + b.r * 1.5, n > .6 && 'runLookBack' in C ? 'runLookBack' : kin(C, 'runPanic', b.trait));
    const y = Math.atan2(b.x - q.x, b.z - q.z), eye = { x: b.x, y: 1.5, z: b.z }; q.stay(kin(C, clipFor(w.person, b.trait < .4 ? 'cower' : b.trait < .7 ? 'look' : b.trait < .86 ? 'film' : 'phone'), n), 2.6 + b.r * 5, y, eye); if (n > .5) q.stay(kin(C, 'stand', n), 1.5 + n * 2, y + .4);
    const p = {}; let T = q.T + 7; for (let i = 0; i < 8; i++) { w.at(clockAt(b.t0 + T), p); if (p.hide || isRoad(p.x, p.z) || !G.free(p.x, p.z, .24)) { T += 4; continue; } const g = G.route(q.x, q.z, p.x, p.z); if (!g) { T += 6; continue; } const v = g.len / Math.max(.1, T - q.T - .21); if (T - q.T > .5 && v > .7 && v < 2.5) { q.go(g, v, v > 1.9 ? ('jog' in C ? 'jog' : 'run') : v > 1.6 && 'hurryLate' in C ? 'hurryLate' : 'walk', true); return q; } T = q.T + Math.max(1, g.len / (v >= 2.5 ? 1.9 : 1.2)); }
    b.open = true; return q; // no way back for now: they stay until nobody looks
  }
  /** A player's shot at T, with the rounded numbers everyone shares: the city runs first, whoever it leaves standing ducks here. */
  scatter(x, z, T, t) { if (this.happenings && this.happenings.onShot) this.happenings.onShot(x, z, T); this.startle(t, x, z); }
  startle(t, x, z, R = 24) {
    let i = 0, runs = 0;
    for (const w of this.walkers) {
      i++; if (w.x === undefined || this.bends.has(w) || w.over || !ordinary(w.person)) continue; const d = Math.hypot(w.x - x, w.z - z); if (d > R || inAve(w.x)) continue; const r = (Math.sin(w.x * 91.7 + w.z * 47.3 + t) + 1) / 2; if (r < d / R - .25) continue;
      const trait = i * .618034 % 1, q = (r * 7.3 + trait) % 1; let kind = d < 14 ? (q < .36 ? 'run' : q < .62 ? 'cower' : q < .73 ? 'startle' : q < .84 ? 'handsUp' : q < .9 ? 'film' : 'cower') : q < .18 ? 'run' : q < .5 ? 'look' : q < .66 ? 'startle' : q < .8 ? 'film' : 'cower'; if (kind === 'run' && ++runs > 8) kind = 'cower';
      this.fright(w, kind, clockAt(t + .1 + d * .018 + r * .3), 1.6 + (1 - d / R) * 3 + r, x, z, r, trait);
    }
  }
  /** One person, one reaction to something at (x, z). */
  fright(w, kind, t0, hold, x, z, r, trait) {
    const C = PEOPLE[w.person].clips, b = { mode: kind === 'run' ? 'tour' : 'startle', t0, hold, x, z, r, trait, clip: null, turn: kind !== 'cower' && kind !== 'startle', eye: { x, y: 1.5, z } };
    if (kind === 'back') { const l = Math.hypot(w.x - x, w.z - z) || 1; b.nx = (w.x - x) / l; b.nz = (w.z - z) / l; b.amp = Math.max(0, 1.25 * this.collide.sweep(w.x, w.z, w.x + b.nx * 1.25, w.z + b.nz * 1.25, .3) - .1); if (isRoad(w.x + b.nx * 1.4, w.z + b.nz * 1.4)) b.amp = 0; kind = r < .5 && 'handStop' in C ? 'handStop' : 'handsUp'; }
    b.clip = kind === 'run' ? 'look' : kin(C, clipFor(w.person, kind === 'startle' && !('startle' in C) ? 'look' : kind), (r * 3.1 + trait) % 1); if (C[b.clip].once) b.hold = Math.max(.8, Math.min(hold, C[b.clip].dur)); else if (kind === 'film') b.hold += 3; this.bend(w, b);
  }
  /** Everybody has an opinion about a drawn gun. Looked at four times a second. */
  gunshy(t) {
    for (const P of this.players) {
      if (!P.drawn || P.state === 'held') continue; let i = 0, runs = 0;
      for (const w of this.walkers) {
        i++; if (w.x === undefined || this.bends.has(w) || w.over || !ordinary(w.person)) continue; const dx = w.x - P.x, dz = w.z - P.z, d = Math.hypot(dx, dz); if (d > 9 || d < .3 || inAve(w.x) || isRoad(w.x, w.z)) continue; const was = this.shy.get(w); if (was !== undefined && Math.abs(since(t, was)) < 26) continue;
        const aimed = (-Math.sin(P.yaw) * dx - Math.cos(P.yaw) * dz) / d, trait = i * .618034 % 1, r = dice(trait * 91, Math.floor(clockAt(t) * 4), 3); if (r > (aimed > .97 ? .8 : aimed > .3 ? .3 : .1) * (1.15 - d / 10) || !clear(P.x, P.z, w.x, w.z)) continue; this.shy.set(w, t);
        const q = dice(trait * 91, t, 5), kind = aimed > .97 && q < .5 ? 'handsUp' : q < .3 ? 'back' : q < .44 ? 'handsUp' : q < .58 ? 'film' : q < .78 && runs++ < 2 ? 'run' : q < .9 ? 'startle' : 'cower'; this.fright(w, kind, clockAt(t + .05 + q * .3), 2.2 + q * 2.5, P.x, P.z, q, trait);
      }
    }
  }
  /** You walked into somebody. */
  jostle(t, me) {
    if (!(me.speed > 1.1) || me.state !== 'hunt') return; for (const w of this.walkers) {
      if (w.x === undefined || Math.abs(w.x - me.x) > .62 || Math.abs(w.z - me.z) > .62 || this.bends.has(w) || w.over || !ordinary(w.person) || !w.body || w.body.pin) continue; const was = this.shy.get(w); if (was !== undefined && Math.abs(since(t, was)) < 9) continue; this.shy.set(w, t);
      const o = this.o; o.hide = false; w.at(t, o, me); const side = Math.cos(o.yaw) * (me.x - w.x) - Math.sin(o.yaw) * (me.z - w.z), q = dice(t, w.x, w.z); this.bend(w, { mode: 'bump', t0: clockAt(t - .001), clip: side > 0 ? 'bumpL' : 'bumpR', stare: 1.2 + q * 1.8, cross: q > .68, eye: { x: me.x, y: 1.6, z: me.z } });
    }
  }
  /** Those standing on the line step aside. */
  dodge(t, p) { for (const w of this.walkers) { if (w.x === undefined || this.bends.has(w) || w.over) continue; const ax = w.x - p.x, az = w.z - p.z, a = ax * p.dx + az * p.dz, s = ax * -p.dz + az * p.dx; if (a < 0 || a > p.L + 3 || Math.abs(s) > 1.9) continue; const k = s < 0 ? -1 : 1; const nx = -p.dz * k, nz = p.dx * k, amp = 2.3 - Math.abs(s); this.bend(w, { mode: 'dodge', t0: clockAt(t + .15), nx, nz, amp: amp * this.collide.sweep(w.x, w.z, w.x + nx * amp, w.z + nz * amp, .28) }); } }

  // ---- looking around ----------------------------------------------------------------------------------
  /** Can this client's player see the spot? */
  seen(x, z, P = this.me) { if (!P) return false; const dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz); if (d < 4) return true; if (d > 90) return false; return (-Math.sin(P.yaw) * dx - Math.cos(P.yaw) * dz) / d > .5 && clear(P.x, P.z, x, z); }
  seenByAny(x, z) { for (const P of this.players) if (P.state !== 'held' && this.seen(x, z, P)) return true; return false; }
  standable(x, z) { if (x < BOUNDS.xMin + 3 || x > BOUNDS.xMax - 3 || z < BOUNDS.zMin + 3 || z > BOUNDS.zMax - 3 || isRoad(x, z) || groundY(x, z) > .4) return false; const p = this.p; p.x = x; p.z = z; this.collide.resolve(p, .4); return Math.abs(p.x - x) + Math.abs(p.z - z) < .02; }
  /** Somewhere nobody is looking, with a free way to P. */
  spot(T, P, r0, r1) { for (let i = 0; i < 30; i++) { const a = T.rnd() * TAU, r = r0 + T.rnd() * (r1 - r0), x = P.x + Math.sin(a) * r, z = P.z + Math.cos(a) * r; if (this.standable(x, z) && !this.seenByAny(x, z) && clear(P.x, P.z, x, z)) return { x, z }; } return null; }
  /** Up against a building, facing the street, where nobody is looking yet. Sets T.x, T.z and the heading T.f. */
  byWall(T, P) {
    const all = Object.values(BUILDINGS), n = Math.floor(T.rnd() * all.length); for (let i = 0; i < all.length; i++) for (let b = all[(n + i) % all.length], w = 0; w < b.poly.length; w++) { const A = b.poly[w], C = b.poly[(w + 1) % b.poly.length], l = Math.hypot(C[0] - A[0], C[1] - A[1]), u = l * (.1 + T.rnd() * .8), nx = -(C[1] - A[1]) / l, nz = (C[0] - A[0]) / l, x = A[0] + (C[0] - A[0]) * u / l + nx * .5, z = A[1] + (C[1] - A[1]) * u / l + nz * .5, d = Math.hypot(x - P.x, z - P.z); if (d > 9 && d < 42 && this.standable(x, z) && !this.seenByAny(x, z)) { T.x = x; T.z = z; T.f = Math.atan2(nx, nz); return true; } } return false;
  }
  /** A walker standing or passing near a point. */
  near(x, z, R) { let best = null, m = R; for (const w of this.walkers) { if (w.x === undefined || this.bends.has(w) || !ordinary(w.person) || isRoad(w.x, w.z)) continue; const d = Math.hypot(w.x - x, w.z - z); if (d < m) { m = d; best = w; } } return best && { w: best, x: best.x, z: best.z }; }
  /** Somebody out of the crowd at the right distance, picked by seed. */
  someone(T, P, r0, r1) { let best = null, top = -1; const turn = T.rnd(); for (const w of this.walkers) { if (w.x === undefined || this.bends.has(w) || !ordinary(w.person) || isRoad(w.x, w.z)) continue; const d = Math.hypot(w.x - P.x, w.z - P.z); if (d < r0 || d > r1 || !clear(P.x, P.z, w.x, w.z)) continue; const s = (turn * 997 + w.x * 13.7 + w.z * 7.1) % 1, k = s < 0 ? s + 1 : s; if (k > top) { top = k; best = w; } } return best; }
  aimedAt(a, me) { const dx = a.px - me.x, dz = a.pz - me.z, d = Math.hypot(dx, dz) || 1; return (-Math.sin(me.yaw) * dx - Math.cos(me.yaw) * dz) / d > .985; }
  /** A place high up with a clear line to P: a low roof, or a window clear of the signs. Prefers one you could notice. */
  perch(T, P) {
    const names = Object.keys(BUILDINGS); let best = null, top = -1;
    for (let i = 0; i < 60; i++) {
      const name = names[Math.floor(T.rnd() * names.length)], b = BUILDINGS[name], w = Math.floor(T.rnd() * b.poly.length), A = b.poly[w], B2 = b.poly[(w + 1) % b.poly.length], l = Math.hypot(B2[0] - A[0], B2[1] - A[1]), u = l * (.12 + T.rnd() * .76), y = b.h <= 45 ? b.h + .5 : 15 + T.rnd() * 22;
      if (b.h > 45 && b.signs.some((s) => s[0] === w && u > s[1] - 1.5 && u < s[2] + 1.5 && y > s[3] - 1.5 && y < s[4] + 1.5)) continue;
      const nx = -(B2[1] - A[1]) / l, nz = (B2[0] - A[0]) / l, x = A[0] + (B2[0] - A[0]) * u / l + nx * .25, z = A[1] + (B2[1] - A[1]) * u / l + nz * .25, dx = P.x - x, dz = P.z - z, d = Math.hypot(dx, dz);
      if (d < 26 || d > 95 || (dx * nx + dz * nz) / d < .25 || !clear(x, z, P.x, P.z, name)) continue; const k = (this.seen(x, z, P) ? 1 : 0) + T.rnd() * .5 - d * .004; if (k > top) { top = k; best = [x * (1 - LEAN * y), y, z, name]; }
    }
    return best;
  }

  // ---- casting -----------------------------------------------------------------------------------------
  add(T, role, person, x, z, yaw, walker = null) {
    const a = new Actor(T, role, PEOPLE[person] ? person : kinds()[0], x, z, yaw); a.ct = this.now; if (walker) { a.from = walker; const o = this.o; o.hide = false; o.s = 1; walker.at(this.now, o); a.ya = o.yaw; a.size = o.s || 1; a.adopt(o, this.now); this.bend(walker, { mode: 'gone' }); }
    T.actors.push(a); return a;
  }
  undo(T) { for (const a of T.actors) if (a.from) this.unbend(a.from); T.actors.length = 0; }
  /** First person on stage. 'crowd' = take over a passer-by; 'behind' = walk in from where nobody is looking. */
  lead(T, role, P, r0, r1, how) {
    if (!T.own) { const w = this.near(T.x, T.z, 1.6), x = T.x, z = T.z; return this.add(T, role, T.kind || (w ? w.w.person : dress(role, T.rnd, this.target.person)), x, z, Math.atan2(P.x - x, P.z - z), w && baseOf(w.w.person) === baseOf(T.kind || '') ? w.w : null); }
    let a = null; if (how === 'placed') a = this.add(T, role, dress(role, T.rnd, this.target.person), T.x, T.z, T.f); if (how === 'crowd') { const w = this.someone(T, P, r0, r1); if (w) a = this.add(T, role, w.person, w.x, w.z, 0, w); }
    if (!a) { const s = this.spot(T, P, Math.max(9, r0), Math.max(18, r1)); if (!s) return null; a = this.add(T, role, dress(role, T.rnd, this.target.person), s.x, s.z, Math.atan2(P.x - s.x, P.z - s.z)); }
    T.x = a.px; T.z = a.pz; T.kind = a.person; return a;
  }
  /** Company for the first: beside them, or (apart) coming from another side. */
  extra(T, role, P, beside, apart = false) {
    const a = T.actors[0]; let s = apart ? this.spot(T, P, 9, 17) : null; if (!s && !apart) for (let i = 0; i < 12 && !s; i++) { const k = T.rnd() * TAU, x = a.px + Math.sin(k) * beside, z = a.pz + Math.cos(k) * beside; if (this.standable(x, z) && (T.actors.length && !a.from || !this.seenByAny(x, z))) s = { x, z }; }
    if (!s && role !== 'police') { const w = this.near(apart ? P.x - (a.px - P.x) : a.px, apart ? P.z - (a.pz - P.z) : a.pz, apart ? 9 : 7); if (w) return this.add(T, role, w.w.person, w.x, w.z, 0, w.w); } if (!s) return null;
    return this.add(T, role, dress(role === 'grabber' ? 'tough' : role, T.rnd, this.target.person), s.x, s.z, Math.atan2(P.x - s.x, P.z - s.z));
  }

  // ---- moving people -----------------------------------------------------------------------------------
  halt(a, dt) { a.v = Math.max(0, a.v - 5 * dt); if (a.v > .02) this.slide(a, dt); }
  face(a, x, z, dt, rate = 5) { const d = turnTo(a.ya, Math.atan2(x - a.px, z - a.pz)); a.ya += clamp(d * 5, -rate, rate) * dt; }
  slide(a, dt) {
    const p = this.p, m = a.v * dt; p.x = a.px + Math.sin(a.ya) * m; p.z = a.pz + Math.cos(a.ya) * m; this.collide.resolve(p, .3); if (this.movers) for (const f of this.movers) f(this.now, p, .3);
    p.x = clamp(p.x, BOUNDS.xMin, BOUNDS.xMax); p.z = clamp(p.z, BOUNDS.zMin, BOUNDS.zMax); const g = groundY(p.x, p.z); if (g - a.py > .6) { a.v *= .5; return 0; } const d = Math.hypot(p.x - a.px, p.z - a.pz); a.px = p.x; a.pz = p.z; a.py += (g - a.py) * (1 - Math.exp(-dt * 11)); a.ph += d / (strideOf(a.person, a.clip === 'jog' ? 'jog' : a.gait) * a.size); a.pr += d / ((RUNS.test(a.clip) && PEOPLE[a.person].clips[a.clip].stride || runStride(a.person)) * a.size); return d;
  }
  /** Walk or run to a point, turning like a person does; stands still in `idle` once there. act: does `idle` on the way as well. Returns the distance left. */
  go(a, x, z, speed, dt, t, stop = .5, idle = 'stand', close = false, act = false) {
    const C = PEOPLE[a.person].clips, d = Math.hypot(x - a.px, z - a.pz) || .001; if (d <= stop + (a.v < .1 ? .35 : 0)) { a.way = null; this.halt(a, dt); a.tilt *= Math.exp(-dt * 8); if (act || a.v < .25) a.play(idle, t); return d; }
    // Round the corner, not through it: a way from the map whenever the straight line is not free.
    const G = this.grid; a.wait -= dt; if (a.wait <= 0) {
      a.wait = .4 + (a.id % 5) * .05; if (G.line(a.px, a.pz, x, z, .32)) a.way = null;
      else if (!a.way || a.ws >= a.way.len - .6 || Math.hypot(a.wx - x, a.wz - z) > 1.5 + d * .06) { const e = G.free(x, z, .3) ? null : G.snap(x, z, .4, 5, true); a.way = G.route(a.px, a.pz, e ? e[0] : x, e ? e[1] : z); a.ws = 0; a.wx = x; a.wz = z; if (!a.way) a.wait = 1.2; }
    }
    let dx = x - a.px, dz = z - a.pz, top = speed; if (a.way) { const q = this.q || (this.q = { x: 0, z: 0, yaw: 0 }), ahead = .75 + a.v * .16; a.way.at(a.ws, q); while (a.ws < a.way.len && Math.hypot(q.x - a.px, q.z - a.pz) < ahead) { a.ws += .2; a.way.at(a.ws, q); } dx = q.x - a.px; dz = q.z - a.pz; top *= Math.max(.6, 1 - Math.abs(a.way.bend(Math.min(a.way.len, a.ws + .3))) * .3); }
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; for (const o of this.near4(a)) { const ax = a.px - o.x, az = a.pz - o.z, q = Math.hypot(ax, az) || 1, k = Math.max(0, (close ? .5 : 1.15) - q) * 1.6; dx += ax / q * k + -az / q * k * .5; dz += az / q * k + ax / q * k * .5; }
    if (a.vt > 0) a.vt -= dt; else a.veer = 0; const want = Math.atan2(dx, dz) + a.veer, off = turnTo(a.ya, want), turn = clamp(off * 6, -5.5, 5.5); a.ya += turn * dt; a.tilt += (clamp(-turn * a.v * .012, -.16, .16) - a.tilt) * (1 - Math.exp(-dt * 7));
    const goal = Math.min(top, .5 + (d - stop) * 2.2) * Math.max(.15, Math.cos(clamp(off, -1.5, 1.5))); a.v += clamp(goal - a.v, -6 * dt, 4.5 * dt); const m = this.slide(a, dt);
    if (m < a.v * dt * .35 && a.v > .6) { a.stuck += dt; if (a.stuck > .35) { a.stuck = 0; a.vt = .9; a.veer = (a.id % 2 ? 1 : -1) * (a.veer ? -1.5 : 1.1); a.wait = 0; } } else a.stuck = Math.max(0, a.stuck - dt);
    // Heels in at the end of a run; and, rarely, a foot that catches on a sharp corner.
    if ((a.clip === 'skid' || a.clip === 'trip') && since(t, a.ct) < clipDur(a.person, a.clip) * .92) { if (a.clip === 'trip') a.v = Math.min(a.v, 1.7); return d; }
    if (RUNS.test(a.clip) && a.v > 2.6) { if (!close && d - stop < 1.3 && 'skid' in C) { a.play('skid', t, true); return d; } if (a.scared && Math.abs(off) > .8 && 'trip' in C && since(t, a.tripped) > 20) { a.tripped = t; if (dice(a.id, t) < .16) { a.play('trip', t, true); return d; } } }
    a.play(act ? idle : a.v > 2.5 || (RUNS.test(a.clip) && a.v > 2.1) ? 'run' : a.v > 1.95 && speed < 3 && 'jog' in C ? 'jog' : a.v > .2 ? 'walk' : idle, t); return d;
  }
  /** Players and the other people of the same scene, to keep a body's distance from. */
  near4(a) { const L = this.close || (this.close = []), pool = this.pool || (this.pool = []); L.length = 0; let k = 0; for (const P of this.players) { const s = pool[k] || (pool[k] = { x: 0, z: 0 }); k++; s.x = P.x; s.z = P.z; if (Math.hypot(P.x - a.px, P.z - a.pz) < 1.3) L.push(s); } for (const o of a.threat.actors) { if (o === a || o.gone || o.down) continue; const s = pool[k] || (pool[k] = { x: 0, z: 0 }); k++; s.x = o.px; s.z = o.pz; if (Math.hypot(o.px - a.px, o.pz - a.pz) < 1.3) L.push(s); } return L; }
  flee(T, a, P, dt, t, speed) {
    a.scared = speed > 2.5; let R = null; if (!a.goal || Math.hypot(a.goal.x - a.px, a.goal.z - a.pz) < 2) { if ((a.think = (a.think || 0) - dt) <= 0) { a.think = .8; R = this.grid.flight(a.px, a.pz, P.x, P.z, 18, dice(a.id, a.turns, 1)); } }
    if (R) { a.goal = { x: 0, z: 0 }; R.at(R.len, a.goal); a.way = R; a.ws = 0; a.wx = a.goal.x; a.wz = a.goal.z; }
    else if (!a.goal || Math.hypot(a.goal.x - a.px, a.goal.z - a.pz) < 2) { let best = null, top = -1e9; for (let i = 0; i < 12; i++) { const k = i / 12 * TAU + a.id, x = a.px + Math.sin(k) * 18, z = a.pz + Math.cos(k) * 18; if (!clear(a.px, a.pz, x, z) || !this.standable(x, z)) continue; const s = Math.hypot(x - P.x, z - P.z) - (inAve(a.px) || (x - AVE.x0) * (a.px - AVE.x0) > 0 ? 0 : 12); if (s > top) { top = s; best = { x, z }; } } a.goal = best || { x: a.px * 2 - P.x, z: a.pz * 2 - P.z }; }
    this.go(a, a.goal.x, a.goal.z, speed, dt, t, 1, 'look');
  }
  drop(a, t) { if (a.down !== null) return; a.down = t; a.v = 0; a.tilt = 0; a.holds = null; a.lay = layDown(this.grid, a.px, a.pz, a.ya, a.pair[0]); a.play('fall', t, true); }

  // ---- cars. The cross streets carry no traffic of their own, so they are free for us ----------------------
  streetOf(P) { let best = null, m = 14; for (const s of STREETS) { if (s.n === 48 || s.n === 42) continue; const d = Math.abs(P.z - s.z); if (d < m) { m = d; best = s; } } return best; }
  /** One-way as in the city: even streets run east, odd streets west. Best when the car reaches you before the avenue. */
  streetFit(P) { const s = this.streetOf(P); if (!s || Math.abs(P.x) > 60) return 0; const dir = s.n % 2 ? -1 : 1; return P.x * dir < 0 ? 1 : .25; }
  car(T, kind, P) {
    let s, dir; if (T.own) { s = this.streetOf(P); if (!s) return false; dir = s.n % 2 ? -1 : 1; T.x = -dir * 93; T.z = s.z - dir * 1.4; T.kind = kind; } else { s = STREETS.reduce((a, b) => (Math.abs(b.z - T.z) < Math.abs(a.z - T.z) ? b : a)); dir = s.n % 2 ? -1 : 1; }
    for (const o of this.threats) if (o !== T && o.cars.length && !o.cars[0].gone && Math.abs(o.cars[0].sz - s.z) < 1) return false; // one car per street
    T.cars.push({ kind, x: T.x, y: 0, z: T.z, yaw: dir * Math.PI / 2, v: 7, door: 0, window: 0, held: null, dir, sz: s.z, blocked: 0 }); return true;
  }
  /** Drives down its street: brakes for people, waits for the avenue's light, pulls in at stopX if given. */
  roll(T, c, vmax, dt, t, stopX) {
    let free = 60; for (const w of this.walkers) { if (w.x === undefined || Math.abs(w.z - c.z) > 1.7) continue; const a = (w.x - c.x) * c.dir; if (a > 0 && a < free) free = a; } for (const P of this.players) { if (Math.abs(P.z - c.z) > 1.7) continue; const a = (P.x - c.x) * c.dir; if (a > 0 && a < free) free = a; }
    free -= 4; const kerb = c.dir > 0 ? AVE.x0 - 4.5 : AVE.x1 + 4.5, k = clockAt(t) % CYCLE, line = (kerb - c.x) * c.dir - 2.6; if (line > -.5 && (k < WALK[0] - .3 || k > WALK[1] - 5)) free = Math.min(free, line); if (stopX !== undefined) free = Math.min(free, (stopX - c.x) * c.dir);
    const v = Math.min(vmax, Math.sqrt(Math.max(0, 2 * 4.5 * free))); c.v += clamp(v - c.v, -11 * dt, 4 * dt); if (c.v < .03) c.v = 0;
    const V = T.own ? this.me : this.find(T.who), side = Math.sign((V ? V.z : c.z) - c.sz) || 1, zt = stopX !== undefined && Math.abs(stopX - c.x) < 16 ? c.sz + side * 2.5 : c.z, dz = clamp((zt - c.z) * .9, -1, 1) * Math.min(1, c.v / 4); c.z += dz * dt; c.x += c.dir * c.v * dt; if (c.v > .4) c.yaw += turnTo(c.yaw, Math.atan2(c.dir * c.v, dz)) * Math.min(1, dt * 4);
    if (Math.abs(c.x) > 94 && c.x * c.dir > 0) T.away = true;
  }
  /** The line a car takes over the kerb: straight at P, ended by the first thing solid enough to stop it. */
  line(c, P) {
    const l = Math.hypot(P.x - c.x, P.z - c.z) || 1, dx = (P.x - c.x) / l, dz = (P.z - c.z) / l, p = this.p; let L = 0; for (; L < l + 9; L += .5) { const x = c.x + dx * (L + 2.6), z = c.z + dz * (L + 2.6); p.x = x; p.z = z; this.collide.resolve(p, .85); if (Math.abs(p.x - x) + Math.abs(p.z - z) > .25 || (L > 2 && inAve(x)) || groundY(x, z) > .5) break; }
    return { x: c.x, z: c.z, dx, dz, L: Math.max(0, L - .5), s: 0 };
  }

  // ---- violence ----------------------------------------------------------------------------------------
  mayStrike(t) { for (const T of this.threats) if (T.own && T.hold && T.phase === STRIKE) return false; return this.hp > 0 && (this.lastStrike === null || since(t, this.lastStrike) > TUNE.fair.strikeGap); }
  fire(T, a, P, t, o) { this.fireFrom(T, a.px + Math.sin(a.ya) * .6, a.py + 1.36, a.pz + Math.cos(a.ya) * .6, P, t, o, a.role); }
  fireFrom(T, x, y, z, P, t, o, by, skip) {
    const F = TUNE.fair; let hit = false;
    if (T.own && P === this.me && P.state === 'hunt' && clear(x, z, P.x, P.z, skip)) {
      const dx = P.x - x, dz = P.z - z, d = Math.hypot(dx, dz) || 1, across = Math.abs(this.vx * -dz + this.vz * dx) / d; let c = o.aim - d * (o.far ?? F.far) - across * (o.dodge ?? F.dodge) + (P.speed < .4 ? F.still : 0); c = clamp(c, .04, F.chanceMax); hit = this.rnd() < c && this.harm(o.dmg, x, z, by, t, dx / d * .3, dz / d * .3);
    }
    this.say({ type: 'shot', x, y, z, tx: P.x + (hit ? 0 : .9), ty: P.y + 1.3, tz: P.z + (hit ? 0 : .7), at: T.who, mine: T.own, hit, by }); this.startle(t, x, z, 22);
  }
  /** A bullet meant for someone else. Only the line itself is dangerous. */
  stray(T, m, o, P, t) {
    const dx = o.px - m.px, dz = o.pz - m.pz, l = Math.hypot(dx, dz) || 1, ax = P.x - m.px, az = P.z - m.pz, along = (ax * dx + az * dz) / l, off = Math.abs(ax * -dz + az * dx) / l; let hit = false;
    if (T.own && P.state === 'hunt' && along > .5 && along < l && off < 1.1 && this.rnd() < .5) hit = this.harm(.4, m.px, m.pz, 'stray', t, dx / l * .3, dz / l * .3);
    this.say({ type: 'shot', x: m.px + dx / l * .6, y: m.py + 1.36, z: m.pz + dz / l * .6, tx: hit ? P.x : o.px, ty: CURB + 1.3, tz: hit ? P.z : o.pz, at: null, mine: false, hit, by: m.role }); this.startle(t, m.px, m.pz, 20);
  }
  harm(amount, x, z, by, t, px = 0, pz = 0) {
    const F = TUNE.fair; if (this.hp <= 0 || !this.me || this.me.state !== 'hunt' || (this.lastHurt !== null && since(t, this.lastHurt) < F.mercy)) return false;
    const was = this.hp; this.hp = Math.max(0, was - amount); if (was > .9) this.hp = Math.max(this.hp, F.floor); this.lastHurt = t; const down = this.hp <= 0; this.say({ type: 'hurt', amount, x, z, by, hp: this.hp, down, px, pz }); if (down) this.standDown(t); return true;
  }
  /** Down, captured or finished: nobody goes on hunting a player who is out of it. */
  standDown(t) { for (const T of this.threats) if (T.own && T.phase < AFTER) this.phase(T, AFTER, t); this.queue.length = 0; }

  take(T, t, me) {
    const r = rng(hash(T.seed, 'kind')), friends = this.players.some((p) => p !== me && p.state === 'hunt'), mins = since(t, this.begun) / 60, C = TUNE.captive;
    const w = { van: (T.id === 'vangrab' ? 2.6 : .8) * (friends ? 1.4 : .7), coffin: (me.ammo ?? 6) >= C.coffinAmmo ? .25 + (this.alone ? .5 : 0) + this.heat * .5 + Math.min(.6, mins / 8) : 0, cell: 1 + (this.toTarget < 25 ? .6 : 0) }; if (this.lastKind) w[this.lastKind] *= .15;
    let k = r() * (w.van + w.coffin + w.cell); const kind = (k -= w.van) < 0 ? 'van' : (k -= w.coffin) < 0 ? 'coffin' : 'cell'; this.lastKind = kind;
    const spot = this.vanSpot(r), H = HIDEOUTS[this.hide], back = kind === 'van' ? this.beside(spot) : kind === 'cell' && H ? [H.x, H.z - 1.25] : this.exitSpot(r, me); this.captives.set(this.id, { kind, t, x: spot[0], z: spot[1], yaw: spot[2] }); this.heldT = t; this.luckN = 0;
    this.share('held', kind, r2(t), r2(spot[0]), r2(spot[1]), r2(spot[2])); this.say({ type: 'taken', kind, seed: hash(T.seed, 'inside'), ammo: me.ammo ?? 0, vanSpot: spot, back }); for (const o of this.threats) if (o.own && o !== T && o.phase < AFTER) this.phase(o, AFTER, t); this.queue.length = 0;
  }
  /** Kerbs of the cross streets that parked cars and steam stacks leave free. */
  vanSpot(r) {
    const L = []; for (const s of STREETS) { if (s.n === 48 || s.n === 42) continue; for (const x of [westLine(s.z) - 9, westLine(s.z) - 23, eastLine(s.z) + 9, eastLine(s.z) + 23]) for (const side of [-1, 1]) { const z = s.z + side * 3.7, st = STEAM[s.n]; if (Math.abs(x) > 60 || (st !== undefined && Math.abs(x - st) < 5)) continue; let used = false; for (const c of this.captives.values()) if (c.kind === 'van' && Math.hypot(c.x - x, c.z - z) < 12) used = true; const p = this.p; p.x = x; p.z = z; this.collide.resolve(p, 1); if (used || Math.abs(p.x - x) + Math.abs(p.z - z) > .4) continue; L.push([x, z, (s.n % 2 ? -1 : 1) * Math.PI / 2]); } }
    return L.length ? L[Math.floor(r() * L.length) % L.length] : [38, 3.7, -Math.PI / 2];
  }
  beside([x, z]) { const s = this.streetOf({ x, z }) || STREETS[3], side = z > s.z ? 1 : -1; for (const dx of [0, 2.5, -2.5, 5, -5]) for (const o of [s.road + 1.2, s.road + 2.2, s.road + 3]) if (this.standable(x + dx, s.z + side * o)) return [x + dx, s.z + side * o]; return [x, s.z + side * (s.road + 2)]; }
  /** Back on the street after the coffin (the cell has its own door in the city): on the pavement, well away from where it happened. */
  exitSpot(r, me) { for (let i = 0; i < 60; i++) { const L = r() < .5 ? -11.4 : 10.6, z = -220 + r() * 440, x = L + (r() - .5) * 2; if (this.standable(x, z) && Math.hypot(x - me.x, z - me.z) > 70) return [x, z]; } return [-17, -88.7]; }

  // ---- threats: birth, phases, end ---------------------------------------------------------------------
  make(id, own, who, n, seed) { const rnd = rng(seed), T = { id, key: who + ':' + n, own, who, n, seed, rnd, phase: COME, tp: 0, born: 0, k: -1, actors: [], cars: [], thing: null, x: undefined, z: undefined, f: 0, kind: '', hold: null, lostWho: 0 }; T.odds = rnd(); T.odd = rnd() < .5; T.bluff = rnd() < (DECK[id].harmless || 0); return T; }
  deal(id, t, calmly = false) {
    const me = this.me, n = ++this.count, T = this.make(id, true, this.id, n, hash(this.seed, this.id, n)); if (calmly) T.bluff = true; T.born = T.tp = t; if (!DECK[id].cast(this, T, me)) { this.undo(T); return null; }
    this.threats.push(T); if (DECK[id].tone !== 'life') this.recent.push(id); if (this.recent.length > 5) this.recent.shift(); this.cool[id] = t; this.announce(T); DECK[id].enter(this, T); return T;
  }
  announce(T) { const a = T.actors[0], c = T.cars[0]; this.share('th', T.n, T.id, T.phase, r2(T.tp), r2(c ? c.x : a ? a.px : T.x), r2(c ? c.z : a ? a.pz : T.z), T.kind || '-', r2(T.f), T.bluff ? 1 : 0); }
  phase(T, p, t) {
    if (p === T.phase) return; if (p === STRIKE) this.lastStrike = t; const D = DECK[T.id], first = p === AFTER && T.phase !== AFTER; T.phase = p; T.tp = t; if (p !== AFTER) T.k = -1; T.blind = 0; T.quiet = 0; if (p === WINDOW) T.path = null; for (const a of T.actors) a.goal = null; D.enter(this, T);
    if (T.own) { this.announce(T); if (first) { if (this.hp > 0 && D.chain && this.me.state === 'hunt') { const c = D.chain(this, T); if (c) this.queue.push({ id: c[0], at: clockAt(t + c[1]) }); } } }
  }
  /** Another player's threat, told by one complete event. */
  ingest(from, now, [n, id, phase, tp, x, z, kind, f, bluff]) {
    if (!Object.hasOwn(DECK, id) || !Number.isFinite(x + z + tp + phase + f)) return; const key = from + ':' + n; let T = this.threats.find((q) => q.key === key); if (this.over.has(key)) return;
    const P = this.find(from); if (!T) { if (phase >= AFTER || !P || Math.abs(since(now, tp)) > 40) return; T = this.make(id, false, from, n, hash(this.seed, from, n)); T.x = x; T.z = z; T.f = f; T.kind = PEOPLE[kind] || !ordinary(String(kind)) ? kind : ''; if (T.kind === '-') T.kind = ''; T.bluff = !!bluff; T.born = tp; T.tp = tp; if (!DECK[id].cast(this, T, P)) return; this.threats.push(T); if (phase === COME) { DECK[id].enter(this, T); return; } }
    if (since(tp, T.tp) < -.001 || (tp === T.tp && phase === T.phase)) return; const a = T.actors[0], c = T.cars[0]; if (c && T.phase < STRIKE) { if (Math.abs(c.x - x) + Math.abs(c.z - z) > 1) { c.x = x; c.z = z; } } else if (a && !a.down) { if (this.grid.line(a.px, a.pz, x, z, .28)) { a.ex = clamp(x - a.px, -9, 9); a.ez = clamp(z - a.pz, -9, 9); } else if (!this.seen(a.px, a.pz) && !this.seen(x, z)) { a.px = x; a.pz = z; a.way = null; } } // never pulled through a wall
    T.phase = phase; T.tp = tp; T.k = -1; if (phase === WINDOW) T.path = null; for (const q of T.actors) q.goal = null; DECK[id].enter(this, T);
  }
  /** Walk out of the picture. What nobody sees any more is taken away, and the borrowed passer-by returns to the crowd. */
  leave(T, t, dt, P, u) {
    const away = P || this.me; let left = 0;
    for (const a of T.actors) {
      if (a.gone) continue; const hidden = !this.seen(a.px, a.pz);
      if (a.down !== null) { if (hidden && since(t, a.down) > 25 && this.dist(a) > 26) a.gone = true; else left++; continue; }
      if (T.rise && a === T.actors[0] && u < 1.4) { a.play('fall', t, false, true); this.halt(a, dt); left++; continue; }
      if (T.id !== 'vangrab') { a.holds = T.k >= 0 && u < 3 ? a.holds : a.holds === 'pistol' ? null : a.holds; this.flee(T, a, away, dt, t, T.k >= 0 || T.scared || T.hold ? 4.4 : 1.5); }
      if ((hidden && (this.dist(a) > 14 || u > 14)) || u > 60) a.gone = true; else left++;
    }
    for (const c of T.cars) if (!c.gone) { if (T.id === 'taxi' && T.path) { if ((u > 12 && !this.seen(c.x, c.z)) || u > 90) c.gone = true; } else if (T.id !== 'vangrab') { if (T.id !== 'driveby') this.roll(T, c, 9, dt, t); } if (T.away || (u > 70 && !this.seen(c.x, c.z))) c.gone = true; if (!c.gone) left++; }
    return left === 0;
  }
  dist(a) { return this.me ? Math.hypot(a.px - this.me.x, a.pz - this.me.z) : 99; }
  end(T) { for (const a of T.actors) if (a.from && a.down === null) { const b = this.bends.get(a.from); if (b) b.back = true; } this.over.add(T.key); }

  // ---- the director --------------------------------------------------------------------------------------
  enterStage(stage, t) {
    const M = TUNE.mood, r = this.rnd; this.stage = stage; this.stageT = t; this.dealt = 0;
    this.stageLen = stage === 'calm' ? span(r, M.calm) * M.calmScale[this.n - 1] * (this.heat > .6 ? .7 : 1) : stage === 'release' ? span(r, M.release) : stage === 'peak' ? M.peakMax : 1e9; if (stage === 'build') this.pressure = 0; this.say({ type: 'mood', stage });
  }
  /** The next card: the deck is gone through before anything returns; of the next few, the one that suits the moment. */
  draw(tones, me) { return this.pick(tones, me) || (this.reshuffle(), this.pick(tones, me)); }
  reshuffle() { // what was played last goes to the bottom
    const ids = Object.keys(DECK).filter((id) => DECK[id].tone !== 'life' && id !== 'police' && id !== 'witness' && !this.bag.includes(id)), last = this.recent.slice(-3);
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; } for (const id of ids) if (!last.includes(id)) this.bag.push(id); for (const id of ids) if (last.includes(id)) this.bag.push(id);
  }
  pick(tones, me) {
    let best = null, top = 0, looked = 0; for (const id of this.bag) { const D = DECK[id]; if (!tones.includes(D.tone)) continue; const f = D.fit(this, me); if (f <= 0) continue; let same = false; for (const T of this.threats) if (T.id === id && T.phase < AFTER) same = true; if (same) continue; const s = f * (.7 + this.rnd() * .6) * (1 - looked * .07); if (s > top) { top = s; best = id; } if (++looked >= 5) break; }
    if (best) this.bag.splice(this.bag.indexOf(best), 1); return best;
  }
  life(me, t) { // something small nearby: by turns the city's own events and people from the crowd
    const H = this.happenings, list = H && (H.types || H.TYPES || H.constructor.TYPES), types = list ? (Array.isArray(list) ? list : Object.keys(list)) : [];
    if (types.length && H.trigger && this.rnd() < .5) { const type = types[Math.floor(this.rnd() * types.length)]; for (let i = 0; i < 16; i++) { const a = me.yaw + Math.PI + (this.rnd() - .5) * 2.6, d = 16 + this.rnd() * 16, x = me.x + Math.sin(a) * d, z = me.z + Math.cos(a) * d; if (!this.standable(x, z) || !clear(me.x, me.z, x, z)) continue; const seed = hash(this.seed, this.id, 'city', ++this.count), when = r2(clockAt(t + 1)); H.trigger(type, r2(x), r2(z), when, seed); this.share('hp', type, r2(x), r2(z), when, seed); return; } }
    const ids = ['filmer', 'quarrel', 'dancer', 'hurry'].filter((id) => id !== this.lastLife); let best = ids[0], top = 0; for (const id of ids) { const s = DECK[id].fit(this, me) * this.rnd(); if (s > top) { top = s; best = id; } } this.lastLife = best; const T = this.deal(best, t); const pair = PAIRS[best]; if (T && pair && this.stage === 'build' && this.rnd() < .3) this.queue.push({ id: pair[Math.floor(this.rnd() * pair.length)], at: clockAt(t + 5 + this.rnd() * 4) });
  }
  cooled(id, t, s = TUNE.react.cool) { return this.cool[id] === undefined || since(t, this.cool[id]) > s; }
  busy(all = false) { let n = 0; for (const T of this.threats) if (T.phase < AFTER && deadly(T) && (all || T.own)) n++; return n; }

  direct(t, dt, me) {
    const M = TUNE.mood, mins = since(t, this.begun) / 60, u = since(t, this.stageT), F = TUNE.fair; if (since(t, this.begun) < M.grace) return;
    let room = this.busy(true) < F.lethal[this.n - 1] && this.hp > 0;
    // Reactions to what you do, whatever the mood
    if (me.drawn && this.crowd >= 3 && this.cooled('witness', t, TUNE.react.witness) && this.cooled('police', t, 30)) { this.cool.witness = t; this.deal('witness', t); }
    if (this.heat > TUNE.heat.police && this.cooled('police', t) && !this.queue.some((q) => q.id === 'police')) this.queue.push({ id: 'police', at: clockAt(t + 2 + this.rnd() * 3) });
    if (this.toTarget < 16 && (me.drawn || this.suspicion > .5) && !this.target.dead && this.cooled('guard', t, 70) && room && this.stage !== 'release') { this.cool.guard = t; if (this.rnd() < .55 && this.deal('guard', t)) room = false; }
    // What an earlier scene set in motion
    for (let i = 0; i < this.queue.length; i++) { const q = this.queue[i], d = since(t, q.at); if (d < 0) continue; if (d > 25) { this.queue.splice(i--, 1); continue; } if (this.stage === 'release' && q.id !== 'police') continue; const D = DECK[q.id]; if ((D.tone === 'deadly' || D.tone === 'grab') && (!room || (this.lastStrike !== null && since(t, this.lastStrike) < F.strikeGap) || (q.id !== 'police' && D.fit(this, me) <= 0))) continue; this.queue.splice(i, 1); if (this.deal(q.id, t) && deadly({ id: q.id })) room = false; break; }

    if (this.stage === 'calm') { if (u > this.stageLen) this.enterStage('build', t); }
    else if (this.stage === 'build') {
      const P = TUNE.pressure, v = P.base + (me.drawn ? P.drawn : 0) + (this.toTarget < 25 ? P.nearTarget : 0) + (this.alone ? P.alone : 0) + (this.stillFor > 12 ? P.still : 0) + (me.speed > 4 ? P.run : 0) + this.heat * P.heat + mins * P.minute; this.pressure += Math.min(P.max, v * P.scale[this.n - 1]) * dt;
      if (this.pressure > .45 && !this.dealt) { this.dealt = 1; if (this.rnd() < .7) { const id = this.draw(['bait'], me, t); if (id) this.deal(id, t); else if (this.rnd() < .5) { const h = ['photo', 'costume', 'courier'][Math.floor(this.rnd() * 3)]; if (this.cooled(h, t, 90)) this.deal(h, t, true); } } } // a harmless one, so you never know
      if (this.pressure >= 1 && room) this.enterStage('peak', t);
    } else if (this.stage === 'peak') {
      const most = this.rnd2 ?? (this.rnd2 = this.rnd() < M.second + mins * .05 ? 2 : 1);
      if (this.dealt < most && room && u > this.dealt * 5 && this.fails < 6 && (this.nextDeal === undefined || since(t, this.nextDeal) > 0)) { const pair = this.dealt && PAIRS[this.lastDeal] && this.rnd() < .6 ? PAIRS[this.lastDeal].filter((id) => DECK[id].fit(this, me) > 0)[0] : null, id = pair || this.draw(['deadly', 'grab'], me, t); if (id && this.deal(id, t)) { this.dealt++; this.lastDeal = id; } else { this.fails++; this.nextDeal = clockAt(t + 1.5); } }
      if (u > 6 && !this.busy() && (this.dealt >= most || this.dealt && u > 25 || this.fails >= 6) || u > M.peakMax && !this.busy()) this.enterStage('release', t);
    } else if (u > this.stageLen) this.enterStage('calm', t);
    if (this.stage !== 'peak') { this.rnd2 = undefined; this.fails = 0; this.nextDeal = undefined; }
    if ((this.stage === 'calm' || this.stage === 'build') && since(t, this.nextLife) > 0) { this.nextLife = clockAt(t + span(this.rnd, this.stage === 'calm' ? M.ambientCalm : M.ambientBuild)); if (!this.threats.some((T) => T.own && T.phase < AFTER)) this.life(me, t); }
  }

  /** Does the target notice you? The one who scares it decides how, and tells the rest. */
  provoke(t, dt, me) {
    const Q = this.target, F = TUNE.target, dx = me.x - Q.px, dz = me.z - Q.pz, d = this.toTarget = Math.hypot(dx, dz) || .01; if (Q.dead) return; const s = Q.active(t), busy = s && since(t, s.t0) < s.settled + 1.5; let up = 0;
    if (!busy && d < F.see && clear(me.x, me.z, Q.px, Q.pz)) { const front = (Math.sin(Q.pyaw) * dx + Math.cos(Q.pyaw) * dz) / d, mine = -(-Math.sin(me.yaw) * dx - Math.cos(me.yaw) * dz) / d; if (front > F.cone || d < 2.2) { if (me.drawn) up += F.drawn * (1.2 - d / F.see); if (mine > .995 && d < 9) up += F.stare; if (me.speed > 3.6 && mine > .8 && d < 8) up += F.rush; } }
    this.suspicion = clamp(this.suspicion + (up ? up * (.7 + Q.nerve * .6) : -F.calm) * dt, 0, 1); if (this.suspicion > .5 && !this.noticed) { this.noticed = true; this.say({ type: 'warn', kind: 'noticed', level: .4, x: Q.px, y: CURB + 1.6, z: Q.pz, key: 'target' }); } else if (this.suspicion < .2) this.noticed = false;
    if (this.suspicion >= 1) this.scareTarget(t, me);
    if (s && s.from === this.id && s.mode === 'shoot') { const u = since(t, s.t0); for (let i = s.fired || 0; i < F.shots; i++) if (u >= F.first + i * F.gap) { s.fired = i + 1; this.targetFires(s, me, t); break; } } else if (s && s.mode === 'shoot') { const u = since(t, s.t0); for (let i = s.fired || 0; i < F.shots; i++) if (u >= F.first + i * F.gap) { s.fired = i + 1; const P = this.find(s.from); if (P && u < F.first + i * F.gap + 1) this.targetFires(s, P, t); break; } }
  }
  targetFires(s, P, t) { const Q = this.target, F = TUNE.target; if (Q.dead) return; Q.holds = 'pistol'; const T = this.fakeT || (this.fakeT = { own: false, who: null }); T.own = s.from === this.id; T.who = s.from; this.fireFrom(T, Q.px + Math.sin(Q.pyaw) * .6, CURB + 1.36, Q.pz + Math.cos(Q.pyaw) * .6, P, t, { dmg: F.dmg, aim: F.aim }, 'target'); }
  scareTarget(t, me, shot = false) {
    const Q = this.target; if (Q.dead) return; const s = Q.active(t); if (s && since(t, s.t0) < s.settled + 1.5) return; this.suspicion = 0; const [dir, gain] = Q.escape(t, me.x, me.z); let mode = gain < 6 ? 'freeze' : 'run'; if (Q.armed && this.toTarget > 4 && this.toTarget < 22 && (me.drawn || shot) && since(t, this.begun) > TUNE.mood.grace && this.mayStrike(t)) mode = 'shoot';
    const t0 = r2(clockAt(t + (shot ? .45 : .2))); if (Q.scare(t0, mode, dir, r2(me.x), r2(me.z), this.id, t)) { this.share('tgt', t0, mode, dir, r2(me.x), r2(me.z)); this.say({ type: 'target', what: 'fled', by: this.id, x: Q.px, z: Q.pz }); if (mode === 'shoot') { this.lastStrike = clockAt(t0 + 1.5); this.say({ type: 'warn', kind: 'aim', level: .9, x: Q.px, y: CURB + 1.5, z: Q.pz, key: 'target' }); } }
  }

  // ---- your own gun --------------------------------------------------------------------------------------
  /** You fired. hit = the walker your ray met first (or null), dist = how far. Tells what it was, and lets the city react. */
  shot(t, me, ray, hit = null, dist = 80) {
    this.me = me; this.now = t; if (this.id === null) this.id = String(me.id ?? 'me'); if (!this.rnd) this.rnd = rng(hash(this.seed, this.id, 'director')); if (this.begun === null) this.begun = t; const H = TUNE.heat; this.heat = Math.min(1, this.heat + H.shot); this.share('bang', r2(t), r2(me.x), r2(me.z)); this.scatter(r2(me.x), r2(me.z), r2(t), t);
    const van = this.vanHit(ray, hit ? dist : 80); if (van) { const c = this.captives.get(van); this.captives.delete(van); this.freedAt.set(van, r2(t)); this.share('free', van, r2(t), 'player'); this.vanOpen(van, c, t); return 'van'; }
    if (hit && hit === this.target) { const Q = this.target; if (Q.dead) return 'miss'; Q.at(t, this.o); const x = r2(this.o.x), z = r2(this.o.z), yaw = r2(this.o.yaw); Q.die(r2(t), this.id, x, z, yaw); this.share('won', r2(t), x, z, yaw); this.wonT = t; this.say({ type: 'target', what: 'down', by: this.id, x, z }); this.standDown(t); return 'target'; }
    if (this.toTarget < TUNE.target.hear) this.scareTarget(t, me, true);
    if (hit && hit.brain === 'actor') { const T = hit.threat; if (hit.down !== null) return 'miss'; this.drop(hit, t); this.share('neu', T.who, T.n, hit.i, r2(t)); if (hit.role === 'police') { this.heat = Math.min(1, this.heat + H.cop); return 'threat'; } if (deadly(T) && !T.bluff) return 'threat'; return this.wrong(hit.px, hit.pz); }
    if (hit && !hit.brain && this.walkers.includes(hit) && !(this.bends.get(hit)?.mode === 'fell')) { const o = this.o; o.hide = false; hit.at(t, o); if (hit.over) hit.over(t, o); const x = o.x, z = o.z; this.bend(hit, { mode: 'fell', t0: t, x, z }); this.share('fell', r2(t), r2(x), r2(z)); return this.wrong(x, z); }
    return 'miss';
  }
  wrong(x, z) { this.heat = Math.min(1, this.heat + TUNE.heat.wrong); this.say({ type: 'wrong', x, z }); return 'wrong'; }
  vanHit(ray, dist) {
    if (!ray) return null; for (const [id, c] of this.captives) { if (c.kind !== 'van' || id === this.id) continue; const s = Math.sin(c.yaw), k = Math.cos(c.yaw), rx = ray.x - c.x, rz = ray.z - c.z, px = rx * k - rz * s, pz = rx * s + rz * k, dx = ray.dx * k - ray.dz * s, dz = ray.dx * s + ray.dz * k; let a = 0, b = dist; for (const [p, d, h] of [[px, dx, 1.1], [pz, dz, 2.75], [ray.y - 1.25, ray.dy, 1.25]]) { if (Math.abs(d) < 1e-7) { if (Math.abs(p) > h) a = 1e9; continue; } const u = (-h * Math.sign(d) - p) / d, v = (h * Math.sign(d) - p) / d; a = Math.max(a, u); b = Math.min(b, v); } if (a < b && clear(ray.x, ray.z, c.x, c.z)) return id; } return null;
  }
  vanOpen(id, c, t, how = 'player') { if (id === this.id) { this.heldT = null; this.lastStrike = t; const [x, z] = c ? this.beside([c.x, c.z]) : [-17, -88.7]; this.say({ type: 'freed', how, x, z }); if (this.rnd) this.enterStage('release', t); } }

  // ---- the others ---------------------------------------------------------------------------------------
  find(id) { for (const P of this.players) if (P.key === id) return P; return null; }
  hear(ev, from) {
    if (!Array.isArray(ev) || ev.length < 2 || from === undefined) return; from = String(from); if (from === this.id) return; const [n, type, ...a] = ev, last = this.heard.get(from); if (!Number.isFinite(n) || (last !== undefined && n <= last)) return; this.heard.set(from, n); const t = this.now ?? a[0];
    if (type === 'th') { if (this.find(from)) this.ingest(from, t, a); else if (this.wait.length < 12) this.wait.push([from, a]); }
    else if (type === 'neu') { const T = this.threats.find((q) => q.key === a[0] + ':' + a[1]), m = T && T.actors[a[2]]; if (m) this.drop(m, a[3]); }
    else if (type === 'tgt') { if (['run', 'freeze', 'shoot'].includes(a[1]) && Number.isFinite(a[0] + a[3] + a[4])) { if (this.target.scare(a[0], a[1], a[2] < 0 ? -1 : 1, a[3], a[4], from, t)) this.say({ type: 'target', what: 'fled', by: from, x: this.target.px, z: this.target.pz }); } }
    else if (type === 'won') { const first = !this.target.dead; if (Number.isFinite(a[0] + a[1] + a[2] + a[3]) && this.target.die(a[0], from, a[1], a[2], a[3])) { this.standDown(t); if (first) this.say({ type: 'target', what: 'down', by: from, x: a[1], z: a[2] }); } }
    else if (type === 'bang') { if (Number.isFinite(a[1] + a[2]) && Math.abs(since(t, a[0])) < 3) this.scatter(a[1], a[2], a[0], t); }
    else if (type === 'fell') { const w = this.whoWas(a[0], a[1], a[2]); if (w) this.bend(w, { mode: 'fell', t0: a[0], x: a[1], z: a[2] }); }
    else if (type === 'held') { const f = this.freedAt.get(from); if (Number.isFinite(a[1] + a[2] + a[3] + a[4]) && !this.captives.has(from) && (f === undefined || since(a[1], f) > 0)) this.captives.set(from, { kind: a[0], t: a[1], x: a[2], z: a[3], yaw: a[4] }); }
    else if (type === 'free') { const id = String(a[0]), c = this.captives.get(id); this.freedAt.set(id, a[1]); if (c && since(a[1], c.t) >= 0) { this.captives.delete(id); this.vanOpen(id, c, t, a[2]); } }
    else if (type === 'hp') { if (this.happenings && this.happenings.trigger && Math.abs(since(t, a[3])) < 60) this.happenings.trigger(a[0], a[1], a[2], a[3], a[4]); }
  }
  whoWas(t0, x, z) { let best = null, m = 1.3; const o = this.o; for (const w of this.walkers) { const b = this.bends.get(w); if (b && b.mode !== 'startle' && b.mode !== 'tour' && b.mode !== 'bump') continue; o.hide = false; w.at(t0, o); if (o.hide) continue; if (b && b.tour && since(t0, b.t0) > 0) b.tour.at(since(t0, b.t0), o); const d = Math.hypot(o.x - x, o.z - z); if (d < m) { m = d; best = w; } } return best || this.near(x, z, 1.6)?.w || null; }

  /** Your own captivity in the van: another player, or something in the crowd, can end it. */
  locked(t, me) {
    const c = this.captives.get(this.id); if (!c) return; const C = TUNE.captive, u = since(t, c.t); if (since(t, this.heldT ?? t) > C.refresh) { this.heldT = t; this.share('held', c.kind, r2(c.t), r2(c.x), r2(c.z), r2(c.yaw)); } if (c.kind !== 'van') return; let open = false;
    for (const T of this.threats) if (T.phase === STRIKE) { const a = T.actors[0], k = T.cars[0], x = k ? k.x : a ? a.px : 1e4, z = k ? k.z : a ? a.pz : 1e4; if (Math.hypot(x - c.x, z - c.z) < 9) open = true; } // someone else's trouble reaches the van
    const D = this.happenings && this.happenings.danger ? this.happenings.danger(t) : null; if (D) for (const i of D) if (i.free !== false && Math.hypot(i.x - c.x, i.z - c.z) < (i.r || 4) + 3) open = true;
    const k = Math.floor((u - C.luckAfter) / C.luckEvery); if (k > this.luckN) { this.luckN = k; if (rng(hash(this.seed, this.id, r2(c.t), k))() < C.luck[this.n - 1]) open = true; } if (open && u > 12) { this.captives.delete(this.id); this.share('free', this.id, r2(t), 'crowd'); this.vanOpen(this.id, c, t, 'crowd'); }
  }
  /** The city's own accidents: { id, x, z, r, hurt: false or 0..1, by }. Each can touch you once. */
  dangers(t, me) {
    // Never out of the blue: a light at the edge first, and only whoever is still standing there a moment later is hit. Nothing in the quiet opening.
    if (since(t, this.begun) < TUNE.mood.grace) return; const D = this.happenings && this.happenings.danger ? this.happenings.danger(t) : null; if (!D) return; for (const i of D) { const hurt = i.hurt ?? i.dmg ?? 0; if (!hurt) continue; const d = Math.hypot(i.x - me.x, i.z - me.z), r = i.r || 1.5; if (d > r + 4) continue; const key = i.id ?? i.type + ':' + Math.round(i.x) + ':' + Math.round(i.z), last = this.incidents.get(key); if (last !== undefined && since(t, last) < 30) continue;
      const tell = key + ':' + i.how, w = this.told.get(tell); if (!w || since(t, w.seen) > 2) { this.told.set(tell, { t, seen: t }); this.say({ type: 'warn', kind: 'accident', level: .6, x: i.x, y: CURB + 1.4, z: i.z, key }); continue; } w.seen = t;
      if (d > r || since(t, w.t) < this.react(1)) continue; if (this.harm(hurt === true ? .4 : hurt, i.x, i.z, i.by || i.type, t, (me.x - i.x) / (d || 1) * .5, (me.z - i.z) / (d || 1) * .5)) this.incidents.set(key, t); }
  }

  // ---- every frame ----------------------------------------------------------------------------------------
  tick(t, dt, me, party = null) {
    this.now = t; this.dt = dt; this.me = me;
    if (this.id === null) this.id = String(me.id ?? 'me'); if (!this.rnd) this.rnd = rng(hash(this.seed, this.id, 'director')); if (this.begun === null) this.begun = t; if (this.stageT === null) { this.enterStage('calm', t); this.stageLen += TUNE.mood.grace; this.nextLife = clockAt(t + 14); }
    // Who is here
    const L = this.players; L.length = 0; me.key = this.id; L.push(me);
    if (party) { if (party instanceof Map) for (const [id, p] of party) this.join(p, id); else for (const p of party) this.join(p, p.id); } this.n = clamp(L.length, 1, 4);
    if (this.wait.length) { const w = this.wait; this.wait = []; for (const [from, a] of w) if (this.find(from)) this.ingest(from, t, a); }
    for (const id of this.captives.keys()) if (id !== this.id && !this.find(id)) this.captives.delete(id); else if (id !== this.id) { const p = this.find(id), c = this.captives.get(id); if (p.state === 'hunt' && since(t, c.t) > 6) { this.captives.delete(id); this.freedAt.set(id, clockAt(t)); } }
    // How you move
    if (this.ox !== null && dt > 0) { const vx = (me.x - this.ox) / dt, vz = (me.z - this.oz) / dt, k = 1 - Math.exp(-dt * 8), far2 = Math.hypot(vx, vz) > 12; this.vx += ((far2 ? 0 : vx) - this.vx) * k; this.vz += ((far2 ? 0 : vz) - this.vz) * k; } this.ox = me.x; this.oz = me.z;
    this.wriggle = me.wriggle !== undefined ? me.wriggle : this.wriggle + (me.speed > .3 ? dt * 3 : 0); this.stillFor = me.speed < .3 ? this.stillFor + dt : 0;

    const Q = this.target, o = this.o; o.hide = false; Q.at(t, o); Q.px = o.x; Q.pz = o.z; Q.pyaw = o.yaw; { const s = Q.active(t), u = s ? since(t, s.t0) : 0, tel = PHONE_CLIPS.has(o.clip) && !(o.clip2 && o.mix > .5) || !!o.clip2 && o.mix > .5 && PHONE_CLIPS.has(o.clip2); Q.holds = Q.dead ? null : s && s.mode === 'shoot' && u > .3 && u < 6 ? 'pistol' : tel ? 'phone' : null; }
    const pose = this.pose || (this.pose = { x: 0, y: 0, z: 0, yaw: 0, kind: '', clip: '', phase: 0, dead: false }); pose.x = o.x; pose.y = o.y ?? CURB; pose.z = o.z; pose.yaw = o.yaw; pose.kind = Q.person; pose.clip = o.clip; pose.phase = o.phase; pose.dead = !!Q.dead;
    { const s = Q.active(t), k = !Q.dead && !s && this.toTarget < TUNE.target.see ? clamp(this.suspicion * 2 - .15, 0, 1) : 0; Q.eye.x = me.x; Q.eye.y = (me.y ?? CURB) + 1.6; Q.eye.z = me.z; Q.eyeK += (k - Q.eyeK) * (1 - Math.exp(-dt * 5)); }

    const hunting = me.state === 'hunt' && this.hp > 0;
    if ((this.senseT -= dt) <= 0) { // slower senses, four times a second
      this.senseT = .25; let near = 0; for (const w of this.walkers) if (w.x !== undefined && Math.abs(w.x - me.x) < 9 && Math.abs(w.z - me.z) < 9) near++; this.crowd = near; let friend = 99; for (const p of L) if (p !== me) friend = Math.min(friend, Math.hypot(p.x - me.x, p.z - me.z)); this.alone = near < 3 && friend > 16;
      for (const [w, b] of this.bends) if (b.back) { o.hide = false; w.at(t, o); if (!this.seen(o.x, o.z) && (w.x === undefined || !this.seen(w.x, w.z))) this.unbend(w); }
      this.gunshy(t); if (hunting) this.dangers(t, me); if (me.state === 'held') this.locked(t, me); else if (this.captives.has(this.id) && since(t, this.captives.get(this.id).t) > 3) { const c = this.captives.get(this.id); this.captives.delete(this.id); this.share('free', this.id, r2(t), 'self'); if (c && this.stage !== 'release') this.enterStage('release', t); }
      if (Q.dead && Q.dead.by === this.id && since(t, this.wonT) > 5) { this.wonT = t; this.share('won', Q.dead.t, Q.dead.x, Q.dead.z, Q.dead.yaw); }
    }
    this.jostle(t, me);
    const H = TUNE.heat; this.heat = clamp(this.heat + (hunting && me.drawn && this.crowd > 1 ? H.drawn : -H.decay) * dt, 0, 1); if (this.hp > 0 && this.hp < 1 && since(t, this.lastHurt ?? t) > TUNE.fair.regenAfter) this.hp = Math.min(1, this.hp + TUNE.fair.regen * dt);
    if (!Q.dead) { if (hunting) { this.provoke(t, dt, me); this.direct(t, dt, me); } else if (this.threats.some((T) => T.own && T.phase < AFTER)) this.standDown(t); }

    for (let i = 0; i < this.threats.length; i++) {
      const T = this.threats[i], P = T.own ? me : this.find(T.who); let u = Math.max(0, since(t, T.tp)); const D = DECK[T.id]; for (const a of T.actors) a.pin = a.down !== null && since(t, a.down) > .8; for (const a of T.actors) if (a.ex || a.ez) { const k = 1 - Math.exp(-dt * 6); a.px += a.ex * k; a.pz += a.ez * k; a.ex *= 1 - k; a.ez *= 1 - k; if (Math.abs(a.ex) + Math.abs(a.ez) < .01) a.ex = a.ez = 0; }
      if (!T.own && T.phase < AFTER) { T.lostWho = P ? 0 : T.lostWho + dt; if (T.lostWho > 3 || u > 62) { T.phase = AFTER; T.tp = t; T.thing = null; for (const a of T.actors) a.goal = null; u = 0; } }
      if (T.phase < AFTER) { if (P) D.run(this, T, t, dt, P, u); if (T.own && T.phase < AFTER) { const next = D.judge(this, T, t, me, u); if (next !== null && next !== undefined && T.phase < AFTER) this.phase(T, next, t); } }
      else { if (T.id === 'vangrab' || T.id === 'driveby' || T.id === 'taxi') D.run(this, T, t, dt, P || me, u); if (this.leave(T, t, dt, P, u)) { this.end(T); this.threats.splice(i--, 1); } }
      for (const a of T.actors) {
        if (a.down !== null) { if (a.lay !== undefined) a.ya += turnTo(a.ya, a.lay) * (1 - Math.exp(-dt * 5)); if (a.clip === a.pair[0] && since(t, a.down) > clipDur(a.person, a.clip)) a.play('dead', t); a.eyeK = 0; continue; }
        const o = T.id === 'crossfire' && T.actors[1] ? T.actors[a.i ? 0 : 1] : null, k = T.id === 'dancer' || T.id === 'hurry' || (!P && !o) ? 0 : T.phase >= AFTER ? (a.scared ? 0 : .3) : T.phase > COME || o ? .95 : (clockAt(t) + a.id * 1.7) % 5.3 < 1.6 ? .8 : 0; // a glance now and then, until it is no longer a secret
        if (o) { a.eye.x = o.px; a.eye.z = o.pz; a.eye.y = 1.6; } else if (P) { a.eye.x = P.x; a.eye.z = P.z; a.eye.y = (P.y ?? CURB) + 1.6; } a.eyeK += (k - a.eyeK) * (1 - Math.exp(-dt * 5));
      }
    }
    const goal = Q.dead ? .2 : { calm: .08, build: .2 + this.pressure * .4, peak: .75, release: .3 }[this.stage] + (this.busy() ? .2 : 0) + this.heat * .1; this.tension += (clamp(goal, 0, 1) - this.tension) * (1 - Math.exp(-dt * (goal > this.tension ? 1.2 : .35)));
    const M = this.mood; M.stage = this.stage; M.tension = this.tension; M.heat = this.heat; M.hp = this.hp;
    const I = this.intents; I.length = 0; for (const i of this.out) I.push(i); this.out.length = 0; return I;
  }
  /** Where the target is and what they are doing, as last drawn: for the screens in the van. One object, reused; null before the first tick. */
  targetPose() { return this.pose; }
  join(p, id) { if (!p || !Number.isFinite(p.x + p.z)) return; id = String(id); if (id === this.id || this.players.length >= 4) return; p.key = id; if (p.y === undefined) p.y = CURB; if (p.speed === undefined) p.speed = 0; if (p.yaw === undefined) p.yaw = 0; if (p.state === undefined) p.state = 'hunt'; this.players.push(p); }

  actors(t, push) { push(this.target); for (const T of this.threats) for (const a of T.actors) if (!a.gone) push(a); }
  vehicles(t, push) {
    for (const T of this.threats) for (const c of T.cars) if (!c.gone) push(c);
    for (const [id, c] of this.captives) if (c.kind === 'van') { const v = c.v3 || (c.v3 = { kind: 'van', x: c.x, y: 0, z: c.z, yaw: c.yaw, v: 0, door: 0, window: 0, held: id }); push(v); }
  }
  things(t, push) { for (const T of this.threats) if (T.thing) push(T.thing); }
}
