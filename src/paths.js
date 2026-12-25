// WHO WALKS WHERE. Closed routes along the pavements, plazas and crosswalks, worked out once at start-up.
// After that every person is a pure function of the shared clock: no simulation, nothing to send over the network.
//
// A route is walked in stretches: set off, walk, come to rest, and something to do while standing. The lights fix a few of the stops. Everything else is
// up to the walker: a shop window, a shoelace, a friend among the groups, a cab that does not come, a bag left behind. Everybody has several days like
// that and never lives the same one twice running. Pairs and small parties share one day and talk on the way.
//
// Also here, for whoever moves people about:
//   walkGrid(collide)   one map of where a body fits, with path(), line(), round(), snap() and flight(): ways that never lead through a wall
//   fallen(clips, h)    ['fall2', 'dead2'] and so on: a fall and the way of lying that belongs to it
//   Tour                away from one's own route and back again: run there, do that, walk back
//   kin(clips, name, h) one of the clips that may stand in for `name`
//   GROUPS              where people stand about; HAILERS: who has an arm up at the kerb
import { LANES, STREETS, AVE, CURB, CYCLE, WALK, BOUNDS, BUILDINGS, PLAZAS, RECRUIT, STATUES, TKTS, crossZ, groundY, isRoad } from './layout.js';
import { rng } from './kit.js';
import { PEOPLE } from './people.js';
import { LOOKS } from './game/looks.js'; // adds man#1.., woman#1.. to PEOPLE
import { heldIn } from './moves.js';

const STEP = .25, DAY = 3600; // metres between path samples, light cycles per clock wrap
const EASE = 2.8, SETOFF = 1.4; // metres of walking lost by setting off plus stopping, and by setting off alone
const VMIN = 1.02, VMAX = 1.58, PAVE = 1.2, PI = Math.PI, H = PI / 2, TAU = PI * 2;
const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x), smooth = (x) => { const t = clamp(x); return t * t * (3 - 2 * t); }, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** A fixed random number 0..1 for two whole numbers: the same on every machine, nothing to remember. */
const chance = (a, b) => { let h = Math.imul(a ^ Math.imul(b + 1, 0x9e3779b1), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

// ---------------------------------------------------------------------------------------------------------
// Clips that may stand in for each other. Whatever has not been drawn yet is simply left out.

const KIN = {
  run: ['run', 'run2', 'run3'], runPanic: ['runPanic', 'run', 'run2', 'run3'], cower: ['cower', 'cower2'], hurt: ['hurt', 'hurt2', 'hurt3'], startle: ['startle', 'startle2', 'jumpBack'],
  stand: ['stand', 'stand2', 'stand3', 'stand4', 'waitShift'], look: ['look', 'look2', 'look3'], hail: ['hail', 'hail2'], talk: ['talkA', 'talkB', 'talkC', 'talkD', 'talkE'], argue: ['argue', 'rage', 'angryArms'], film: ['film', 'photo', 'selfie'], phone: ['phone', 'phoneCall'],
};
/** One of the clips that may stand in for `name`, chosen by h (0..1). Without any relative: `name` itself. */
export function kin(clips, name, h = 0) {
  const all = KIN[name]; if (!all) return name; let n = 0; for (const k of all) if (k in clips) n++; if (!n) return name;
  let i = Math.min(n - 1, Math.floor(clamp(h) * n)); for (const k of all) if (k in clips && i-- === 0) return k; return name;
}
const FALLS = [['fall', 'dead'], ['fall2', 'dead2'], ['fall3', 'dead3']];
/** A fall and the lying still that belongs to it. h must come from shared data, so that everybody sees the same one. */
export function fallen(clips, h = 0) { const k = Math.min(2, Math.floor(clamp(h) * 3)); for (let i = 0; i < 3; i++) { const p = FALLS[(k + i) % 3]; if (p[0] in clips && p[1] in clips) return p; } return FALLS[0]; }
/** 0..1 from up to three shared numbers (hundredths count). */
export const dice = (a, b = 0, c = 0) => chance(Math.round(a * 100) | 0, (Math.round(b * 100) * 31 + Math.round(c * 100) * 17) | 0);
/** Clips in which somebody holds a telephone. */
export const PHONE_CLIPS = new Set(['phone', 'phoneCall', 'photo', 'selfie', 'film', 'walkPhone', 'walkPhoneL', 'walkPhoneR', 'walkPhoneUp', 'startWalkPhone', 'stopWalkPhone', 'lowPhoto']);
/** What somebody has in the right hand in this frame of theirs: 'phone', one of the things in items.js, or null. */
export const holding = (o) => (PHONE_CLIPS.has(o.clip2 && o.mix > .5 ? o.clip2 : o.clip) ? 'phone' : heldIn(o));

// ---------------------------------------------------------------------------------------------------------
// Where a body fits, and the way there

const onSteps = (x, z, r) => x > TKTS.x0 - r && x < TKTS.x1 + r && z < TKTS.zFront + r && z > TKTS.zBack - r;
const inAvenue = (x) => x > AVE.x0 + .15 && x < AVE.x1 - .15;

/** A line to walk along: at(s, out) fills x, z, yaw at s metres; bend(s) is the turn per metre there. */
export class Route {
  constructor(pts) {
    const P = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > .02); this.pts = P; this.cum = [0];
    for (let i = 1; i < P.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); this.len = this.cum[P.length - 1];
  }
  seg(s) { const c = this.cum; let lo = 0, hi = c.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; } return lo; }
  at(s, out) {
    const P = this.pts; if (P.length < 2) { out.x = P[0][0]; out.z = P[0][1]; return out; } s = s < 0 ? 0 : s > this.len ? this.len : s;
    const i = this.seg(s), a = P[i], b = P[i + 1], l = this.cum[i + 1] - this.cum[i], k = l > 1e-9 ? (s - this.cum[i]) / l : 0; out.x = a[0] + (b[0] - a[0]) * k; out.z = a[1] + (b[1] - a[1]) * k; out.yaw = this.heading(s); return out;
  }
  /** Direction of travel, a little rounded. */
  heading(s) {
    const P = this.pts; if (P.length < 2) return 0; const a = Math.max(0, s - .3), b = Math.min(this.len, s + .3), i = this.seg(a), j = this.seg(b), f = this.cum, u = (a - f[i]) / Math.max(1e-6, f[i + 1] - f[i]), v = (b - f[j]) / Math.max(1e-6, f[j + 1] - f[j]);
    return Math.atan2(P[j][0] + (P[j + 1][0] - P[j][0]) * v - P[i][0] - (P[i + 1][0] - P[i][0]) * u, P[j][1] + (P[j + 1][1] - P[j][1]) * v - P[i][1] - (P[i + 1][1] - P[i][1]) * u);
  }
  bend(s) { return wrap(this.heading(Math.min(this.len, s + .4)) - this.heading(Math.max(0, s - .4))) / .8; }
}

const GRIDS = new WeakMap();
/** The map that belongs to these colliders. Everybody shares it; cells are looked at when somebody first needs them. */
export function walkGrid(collide) { let g = GRIDS.get(collide); if (!g) GRIDS.set(collide, g = new WalkGrid(collide)); return g; }
const NEXT = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]], NUDGE = [[0, 0], [.3, .3], [-.3, -.3], [.3, -.3], [-.3, .3]];
export class WalkGrid {
  constructor(collide) {
    this.c = collide; this.X = Math.floor(BOUNDS.xMin); this.Z = Math.floor(BOUNDS.zMin); this.W = Math.ceil(BOUNDS.xMax) - this.X; this.H = Math.ceil(BOUNDS.zMax) - this.Z; const n = this.W * this.H;
    this.state = new Uint8Array(n); this.px = new Float32Array(n); this.pz = new Float32Array(n); // state: 0 not looked at, 1 no room, 2 room for one, 3 room all round
    this.g = new Float32Array(n); this.from = new Int32Array(n); this.mark = new Int32Array(n); this.shut = new Int32Array(n); this.run = 0; this.heap = []; this.key = new Float32Array(n);
  }
  /** Something solid was moved, added or taken away. */
  reset() { this.state.fill(0); }
  /** Does a body of radius r stand free here? The red steps do not count as ground to walk on. */
  free(x, z, r = .34) { return x > BOUNDS.xMin + r && x < BOUNDS.xMax - r && z > BOUNDS.zMin + r && z < BOUNDS.zMax - r && !onSteps(x, z, r) && this.c.clear(x, z, r); }
  /** Does it get through in a straight line? The two ends may be tight: people stand close to things. */
  line(ax, az, bx, bz, r = .34, avenue = true) {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(L / .22));
    for (let i = 0; i <= n; i++) {
      const k = i / n, x = ax + dx * k, z = az + dz * k, e = Math.min(k, 1 - k) * L, q = e < .5 ? Math.min(r, .16 + e * .4) : r;
      if (!avenue && inAvenue(x)) return false; if (!this.free(x, z, q)) return false;
    }
    return true;
  }
  cell(k) {
    let s = this.state[k]; if (s) return s; const i = k % this.W, j = (k - i) / this.W, x = this.X + i + .5, z = this.Z + j + .5; s = 1;
    for (const q of NUDGE) if (this.free(x + q[0], z + q[1], .40)) { this.px[k] = x + q[0]; this.pz[k] = z + q[1]; s = this.free(x + q[0], z + q[1], 1.2) ? 3 : 2; break; }
    return this.state[k] = s;
  }
  /** The nearest cell with room, best one that can be reached in a straight line. */
  gate(x, z, avenue) {
    const ci = Math.floor(x - this.X), cj = Math.floor(z - this.Z); let any = -1, near = 1e9;
    for (let R = 0; R <= 4; R++) {
      let best = -1, bd = 1e9;
      for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== R || i < 0 || j < 0 || i >= this.W || j >= this.H) continue; const k = j * this.W + i; if (this.cell(k) < 2 || (!avenue && inAvenue(this.px[k]))) continue;
        const d = Math.hypot(this.px[k] - x, this.pz[k] - z); if (d < near) { near = d; any = k; } if (d < bd && this.line(x, z, this.px[k], this.pz[k], .2)) { bd = d; best = k; }
      }
      if (best >= 0) return best;
    }
    return any;
  }
  push(k, f) { const h = this.heap, K = this.key; K[k] = f; let i = h.length; h.push(k); while (i) { const p = (i - 1) >> 1; if (K[h[p]] <= f) break; h[i] = h[p]; i = p; } h[i] = k; }
  pop() { const h = this.heap, K = this.key, top = h[0], last = h.pop(), n = h.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[h[c + 1]] < K[h[c]]) c++; if (K[h[c]] >= K[last]) break; h[i] = h[c]; i = c; } h[i] = last; } return top; }
  /**
   * The way from a to b as corner points [[x, z], ...] with both ends, or null. avenue: may it cross 7th Avenue away from the ends' own side?
   * Left out, it does so only when a and b are not on the same side.
   */
  path(ax, az, bx, bz, { r = .36, avenue, max = 9000 } = {}) {
    if (!Number.isFinite(ax + az + bx + bz)) return null; if (avenue === undefined) avenue = inAvenue(ax) || inAvenue(bx) || (ax < 0) !== (bx < 0);
    if (this.line(ax, az, bx, bz, r, avenue)) return [[ax, az], [bx, bz]];
    const S = this.gate(ax, az, avenue), G = this.gate(bx, bz, avenue); if (S < 0 || G < 0) return null; const { W, H, px, pz, g, from, mark, shut } = this, run = ++this.run, gx = px[G], gz = pz[G]; this.heap.length = 0;
    g[S] = 0; from[S] = -1; mark[S] = run; this.push(S, Math.hypot(px[S] - gx, pz[S] - gz)); let found = false, left = max;
    while (this.heap.length && left-- > 0) {
      const k = this.pop(); if (shut[k] === run) continue; shut[k] = run; if (k === G) { found = true; break; } const i = k % W, j = (k - i) / W, sk = this.state[k];
      for (const [di, dj] of NEXT) {
        const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= W || b >= H) continue; const q = b * W + a; if (shut[q] === run) continue; const sq = this.cell(q); if (sq < 2 || (!avenue && inAvenue(px[q]))) continue;
        const d = Math.hypot(px[q] - px[k], pz[q] - pz[k]), c = g[k] + d * (sq === 2 ? 1.3 : 1) * (inAvenue(px[q]) ? 2.2 : isRoad(px[q], pz[q]) ? 1.25 : 1); if (mark[q] === run && g[q] <= c) continue;
        if ((sk === 2 || sq === 2) && !this.line(px[k], pz[k], px[q], pz[q], .32)) continue; mark[q] = run; g[q] = c; from[q] = k; this.push(q, c + Math.hypot(px[q] - gx, pz[q] - gz));
      }
    }
    if (!found) return null; const raw = [[bx, bz]]; for (let k = G; k >= 0; k = from[k]) raw.push([px[k], pz[k]]); raw.push([ax, az]); raw.reverse();
    const out = [raw[0]]; let i = 0; // pulled tight wherever a body still gets through
    while (i < raw.length - 1) { let j = i + 1, miss = 0; for (let q = i + 2; q < raw.length && miss < 4; q++) if (this.line(raw[i][0], raw[i][1], raw[q][0], raw[q][1], .42, avenue)) { j = q; miss = 0; } else miss++; out.push(raw[j]); i = j; }
    return out;
  }
  /** Corner points to a Route with round corners: as wide as asked where there is room, never through anything. */
  round(pts, R = 1.1, r = .32) {
    const out = [pts[0]], n = pts.length;
    for (let i = 1; i < n - 1; i++) {
      const p = pts[i], a = out[out.length - 1], b = pts[i + 1], la = Math.hypot(p[0] - a[0], p[1] - a[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]); if (la < .1 || lb < .1) { out.push(p); continue; }
      const ux = (p[0] - a[0]) / la, uz = (p[1] - a[1]) / la, vx = (b[0] - p[0]) / lb, vz = (b[1] - p[1]) / lb; let c = Math.min(R * 1.6, la * .9, lb * .48), arc = null;
      for (let go = 0; go < 5 && c > .08; go++, c *= .55) {
        arc = []; let ok = true; for (let k = 0; k <= 8 && ok; k++) { const t = k / 8, m = (1 - t) * (1 - t), e = t * t, x = p[0] - ux * c * m + vx * c * e, z = p[1] - uz * c * m + vz * c * e; ok = this.free(x, z, r) || go === 4; arc.push([x, z]); } if (ok) break; arc = null;
      }
      if (arc) out.push(...arc); else out.push(p);
    }
    if (n > 1) out.push(pts[n - 1]); return new Route(out);
  }
  /** path() and round() in one: a Route or null. */
  route(ax, az, bx, bz, opt) { const p = this.path(ax, az, bx, bz, opt); return p && this.round(p, opt?.R); }
  /** The nearest free place [x, z] round a point, or null. */
  snap(x, z, r = .42, max = 5, avenue = false) {
    if (this.free(x, z, r) && (avenue || !inAvenue(x))) return [x, z];
    for (let d = .35; d <= max; d += .35) { const n = Math.ceil(d * 7); for (let i = 0; i < n; i++) { const a = i / n * TAU, X = x + Math.sin(a) * d, Z = z + Math.cos(a) * d; if (this.free(X, Z, r) && (avenue || !inAvenue(X))) return [X, Z]; } } return null;
  }
  /** Away from (fx, fz), about d metres, by a way that exists. h 0..1: which way a person prefers. A Route or null. */
  flight(x, z, fx, fz, d = 18, h = .5, avenue = false) {
    const base = Math.atan2(x - fx, z - fz) + (h - .5) * .9, side = h * 7 % 1 < .5 ? 1 : -1, was = Math.hypot(x - fx, z - fz); let best = null, score = -1e9, hard = 0;
    for (const q of [1, .62]) for (const o of [0, .4, -.4, .8, -.8, 1.25, -1.25, 1.7, -1.7]) {
      const a = base + o * side, gx = x + Math.sin(a) * d * q, gz = z + Math.cos(a) * d * q; if (!this.free(gx, gz, .5) || inAvenue(gx) || (!avenue && !inAvenue(x) && (gx < 0) !== (x < 0))) continue;
      const straight = this.line(x, z, gx, gz, .4, avenue || inAvenue(x)); if (!straight && ++hard > 5) continue; const p = straight ? [[x, z], [gx, gz]] : this.path(x, z, gx, gz, { avenue: avenue || inAvenue(x), max: 2500 }); if (!p) continue;
      let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (L > d * q * 2.1) continue;
      const s = Math.hypot(gx - fx, gz - fz) - was - Math.abs(o) * 1.5 - (L - d * q) * .6 - (isRoad(gx, gz) ? 5 : 0); if (s > score) { score = s; best = p; } if (straight && q === 1 && Math.abs(o) < .5) return this.round(p);
    }
    return best && this.round(best);
  }
}

/** A small excursion off somebody's own route: ways to run or walk and things to do in between, as a function of the seconds since it began. */
export class Tour {
  constructor(person, x, z, yaw, size = 1) { this.C = PEOPLE[person].clips; this.size = size; this.x = x; this.z = z; this.yaw = yaw; this.T = 0; this.parts = []; this.from = null; }
  /** Along a Route at v m/s. onward = arrive in step instead of coming to a halt. */
  go(route, v, clip, onward = false) {
    if (!(clip in this.C)) clip = v > 2.3 ? 'run' : 'walk'; const L = route.len, a = .4, b = onward ? .02 : .45, T = Math.max(L / v + (a + b) / 2, a + b); v = L / (T - (a + b) / 2);
    this.parts.push({ t: this.T, d: T, route, v, a, b, clip, stride: (this.C[clip].stride || 1.4) * this.size, yaw: this.yaw, look: null }); this.T += T; const o = route.at(L, { x: this.x, z: this.z, yaw: this.yaw }); this.x = o.x; this.z = o.z; this.yaw = o.yaw; return this;
  }
  /** Stand and do something for d seconds, turned to yaw. look = {x, y, z} to keep the eyes on. */
  stay(clip, d, yaw = this.yaw, look = null) { if (!(clip in this.C)) clip = 'stand'; const c = this.C[clip]; if (c.once) d = Math.max(d, c.dur); this.parts.push({ t: this.T, d, route: null, x: this.x, z: this.z, clip, dur: c.dur, once: !!c.once, yaw: this.yaw, to: yaw, look }); this.T += d; this.yaw = yaw; return this; }
  phase(p, v) { if (!p.route) return p.once ? Math.min(.9999, v / p.dur) : v / p.dur; return this.way(p, v) / p.stride; }
  way(p, v) { const r = p.d - v, L = p.route.len; return v < p.a ? p.v * v * v / (2 * p.a) : r < p.b ? L - (r > 0 ? p.v * r * r / (2 * p.b) : 0) : p.v * (v - p.a / 2); }
  at(u, out) {
    const P = this.parts; if (!P.length) return null; let i = P.length - 1; while (i > 0 && P[i].t > u) i--; const p = P[i], v = Math.max(0, u - p.t), q = i ? P[i - 1] : null; out.clip = p.clip; out.phase = this.phase(p, p.route ? Math.min(v, p.d) : v); out.lean = 0; out.pin = false;
    if (p.route) { const s = this.way(p, Math.min(v, p.d)); p.route.at(s, out); out.yaw = p.yaw + wrap(out.yaw - p.yaw) * smooth(v / .35); const l = -p.route.bend(s) * p.v * p.v * .025; out.lean = l > .16 ? .16 : l < -.16 ? -.16 : l; } else { out.x = p.x; out.z = p.z; out.yaw = p.yaw + wrap(p.to - p.yaw) * smooth(v / .6); }
    if (q && v < .28) { out.clip2 = q.clip; out.phase2 = this.phase(q, q.route ? q.d : q.d + v); out.mix = 1 - smooth(v / .28); } else { out.clip2 = null; out.phase2 = 0; out.mix = 0; }
    if (p.look) { out.gaze = p.look; out.gazeK = .9 * smooth(v / .4); } else out.gazeK = 0; out.y = groundY(out.x, out.z); return p;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Ribbons, always listed north to south

const ribbon = (hw, ...names) => ({ hw, pts: names.flatMap((n) => LANES.find((l) => l[0] === n)[1]).sort((a, b) => a[1] - b[1]).filter((p, i, q) => !i || p[1] - q[i - 1][1] > .01) });
const WEST = ribbon(2.1, '7av-west'), EAST = ribbon(2.0, '7av-east-n', '7av-east-s'), BE = ribbon(2.0, '7av-east-n', 'bway-east-s');
const BW = ribbon(2.0, 'bway-west-n'), MIDS = ribbon(1.8, 'bway-mid-s'), MIDN = ribbon(1.2, 'bway-mid-n');

function xAt(L, z) {
  const p = L.pts; if (z <= p[0][1]) return p[0][0];
  for (let i = 1; i < p.length; i++) if (z <= p[i][1]) return p[i - 1][0] + (p[i][0] - p[i - 1][0]) * (z - p[i - 1][1]) / (p[i][1] - p[i - 1][1]);
  return p[p.length - 1][0];
}
function along(L, z0, z1) {
  const a = Math.min(z0, z1) + 2, b = Math.max(z0, z1) - 2, mid = L.pts.filter((p) => p[1] > a && p[1] < b); if (z1 < z0) mid.reverse();
  return [[xAt(L, z0), z0], ...mid, [xAt(L, z1), z1]];
}
/** Down ribbon A, across at z1, back up ribbon B, across at z0. hw belongs to the stretch leaving each corner. */
function block(A, B, z0, z1) {
  const leg = (L, p, q) => { const v = along(L, p, q); return v.map(([x, z], i) => ({ x, z, hw: i === v.length - 1 ? PAVE : L.hw })); };
  return [...leg(A, z0, z1), ...leg(B, z1, z0)];
}
/** Out along one pavement of a cross street and home along the other. */
function side(n, L, xOut) {
  const [z0, z1] = crossZ(STREETS.find((s) => s.n === n));
  return [{ x: xAt(L, z0), z: z0, hw: PAVE }, { x: xOut, z: z0, hw: 1.1 }, { x: xOut, z: z1, hw: PAVE }, { x: xAt(L, z1), z: z1, hw: L.hw }];
}

// ---------------------------------------------------------------------------------------------------------
// From corners to a smooth path

/** Everyone keeps to the right of the ribbon's centre line by `f` of its half-width. Returns points and kerb stops. */
function trace(verts, f, depth, back) {
  const n = verts.length;
  if (back) verts = verts.map((_, i) => ({ x: verts[n - 1 - i].x, z: verts[n - 1 - i].z, hw: verts[(2 * n - 2 - i) % n].hw }));
  const seg = verts.map((a, i) => { const b = verts[(i + 1) % n], l = Math.hypot(b.x - a.x, b.z - a.z), dx = (b.x - a.x) / l, dz = (b.z - a.z) / l; return { dx, dz, ox: -dz * f * a.hw, oz: dx * f * a.hw }; });
  const Q = verts.map((v, i) => {
    const p = seg[(i + n - 1) % n], q = seg[i], cr = p.dx * q.dz - p.dz * q.dx, ax = v.x + p.ox, az = v.z + p.oz, bx = v.x + q.ox, bz = v.z + q.oz;
    if (Math.abs(cr) < .2) return [(ax + bx) / 2, (az + bz) / 2];
    const u = ((bx - ax) * q.dz - (bz - az) * q.dx) / cr; return [ax + p.dx * u, az + p.dz * u];
  });
  const line = Q.map((a, i) => { const b = Q[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return { l, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l }; });
  const pts = [], stops = [];
  for (let i = 0; i < n; i++) {
    const p = line[(i + n - 1) % n], q = line[i], c = Math.min(1.4, .42 * Math.min(p.l, q.l)), [x, z] = Q[i];
    const ax = x - p.dx * c, az = z - p.dz * c, bx = x + q.dx * c, bz = z + q.dz * c;
    for (let k = 0; k <= 10; k++) { const t = k / 10, a = (1 - t) * (1 - t), m = 2 * t * (1 - t), e = t * t; pts.push([ax * a + x * m + bx * e, az * a + z * m + bz * e]); }
    const nx = Q[(i + 1) % n][0];
    if (Math.min(x, nx) < AVE.x0 && Math.max(x, nx) > AVE.x1) { // over 7th Avenue: a place to wait at the kerb
      const east = nx > x, at = east ? AVE.x0 - .75 - depth : AVE.x1 + .75 + depth, d = Math.max(c + .03, Math.abs(at - x) / Math.abs(q.dx)), far = Math.abs((east ? AVE.x1 : AVE.x0) - x) / Math.abs(q.dx);
      stops.push({ i: pts.length, need: far - d + .3 }); pts.push([x + q.dx * d, z + q.dz * d]);
    }
  }
  const cum = [0]; for (let i = 1; i <= pts.length; i++) { const a = pts[i - 1], b = pts[i % pts.length]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const D = cum[pts.length], at = (s) => {
    s = ((s % D) + D) % D; let lo = 0, hi = pts.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const a = pts[lo], b = pts[(lo + 1) % pts.length], l = cum[lo + 1] - cum[lo], k = l > 1e-9 ? (s - cum[lo]) / l : 0; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  };
  return { D, at, stops: stops.map((s) => ({ s: cum[s.i], need: s.need })) };
}

/** Even samples of position, ground height and heading, starting at distance s0. */
function sample(path, s0) {
  const { D, at } = path, N = Math.ceil(D / STEP), h = D / N, X = new Float32Array(N + 1), Z = new Float32Array(N + 1), Y = new Float32Array(N + 1), A = new Float32Array(N + 1);
  let prev = 0;
  for (let i = 0; i <= N; i++) {
    const s = s0 + i * h, p = at(s), a = at(s - .45), b = at(s + .45); X[i] = p[0]; Z[i] = p[1];
    let y = 0; for (let k = -2; k <= 2; k++) { const g = at(s + k * .1); y += groundY(g[0], g[1]) / 5; } Y[i] = y; // a kerb becomes a short step, not a jump
    let w = Math.atan2(b[0] - a[0], b[1] - a[1]); if (i) w = prev + Math.atan2(Math.sin(w - prev), Math.cos(w - prev)); A[i] = prev = w;
  }
  return { N, h, D, X, Y, Z, A };
}

// ---------------------------------------------------------------------------------------------------------
// Timelines
/** Walk the loop once, starting as the light turns. Returns the legs between real stops and the time it took. */
function crossings(D, stops, V, delay) {
  const start = WALK[0] + delay, legs = []; let t = start, i = 0;
  for (;;) {
    const from = stops[i].s; let j = i + 1, end = D;
    for (; j < stops.length; j++) {
      const c = (t + (SETOFF + stops[j].s - from) / V) % CYCLE;
      if (c >= WALK[0] + .4 && c + stops[j].need / V + .7 <= WALK[1]) continue; // light is with them: straight over
      end = stops[j].s; break;
    }
    const T = (end - from + EASE) / V; legs.push({ t: t - start, s: from, d: end - from, T }); t += T;
    if (j >= stops.length) break;
    t += (((start - t) % CYCLE) + CYCLE) % CYCLE; i = j;
  }
  const m = Math.ceil((t - start) / CYCLE - 1e-6); return { start, legs, V, m, idle: m * CYCLE - (t - start) };
}
/** Best fit near the wished speed whose period repeats evenly within the world clock. */
function timeCrossing(D, stops, want, delay) {
  let best = null, score = 1e9;
  for (let k = -12; k <= 12; k++) {
    const V = want * (1 + k * .015); if (V < VMIN || V > VMAX) continue;
    const r = crossings(D, stops, V, delay); if (DAY % r.m) continue;
    const s = r.idle + Math.abs(k) * .8 + (r.idle > CYCLE - (WALK[1] - WALK[0]) ? 40 : 0); if (s < score) { score = s; best = r; }
  }
  return best;
}
/** A loop with no lights: one pause to take in the signs. */
function timeStroll(D, want, start, lo = VMIN, hi = VMAX) {
  let best = null, score = 1e9;
  for (let m = 1; m <= 12; m++) if (DAY % m === 0) for (let pause = 6; pause <= 30; pause += 3) {
    const T = m * CYCLE - pause, V = (D + EASE) / T; if (V < lo || V > hi) continue;
    const s = Math.abs(V - want) * 40 + Math.abs(pause - 13) * .15; if (s < score) { score = s; best = { start, V, m, idle: pause, legs: [{ t: 0, s: 0, d: D, T }] }; }
  }
  return best;
}


// ---------------------------------------------------------------------------------------------------------
// What there is to stop for

const outside = (P, x, z) => { let b = -1e9; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), d = ((x - p[0]) * -(q[1] - p[1]) + (z - p[1]) * (q[0] - p[0])) / l; if (d > b) b = d; } return b; }; // metres outside a footprint, negative within
/** The nearest building wall within 7 m: { d, nx, nz }, the normal pointing at the street. Ends of walls do not count. */
function wallAt(x, z) {
  let best = null;
  for (const k in BUILDINGS) {
    const P = BUILDINGS[k].poly; for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), ux = (q[0] - p[0]) / l, uz = (q[1] - p[1]) / l, u = (x - p[0]) * ux + (z - p[1]) * uz, d = (x - p[0]) * -uz + (z - p[1]) * ux;
      if (d > .3 && d < 7 && u > 1.6 && u < l - 1.6 && (!best || d < best.d)) best = { d, nx: -uz, nz: ux };
    }
  }
  return best;
}
/** Every big screen and poster: middle and outward normal. */
const SIGHTS = Object.values(BUILDINGS).flatMap(({ poly, signs }) => signs.map(([w, u0, u1, y0, y1]) => { const p = poly[w], q = poly[(w + 1) % poly.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), ux = (q[0] - p[0]) / l, uz = (q[1] - p[1]) / l, u = (u0 + u1) / 2; return { x: p[0] + ux * u, y: Math.min(30, (y0 + y1) / 2), z: p[1] + uz * u, nx: -uz, nz: ux }; }));
/** One of the signs that can be read from here, not further than `turn` from the way somebody faces. */
function sightFor(x, z, yaw, turn, h) {
  const can = SIGHTS.filter((s) => { const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz); return d > 16 && d < 90 && dx * s.nx + dz * s.nz > .4 * d && Math.abs(wrap(Math.atan2(-dx, -dz) - yaw)) < turn; });
  return can.length ? can[Math.min(can.length - 1, Math.floor(h * can.length))] : null;
}

const SOUTH = [24, 173], NORTH = [-22.6, -169]; // the two stacks of screens that close the square
/** Loose groups, clear of every ribbon: [x, z, how many, what they face]. No target = talking together. 'wall' = in a row by a shopfront. */
export const GROUPS = [
  [-26.6, -124.2, 3, SOUTH], [-22.4, -123.7, 2, null], [-18.6, -124.3, 3, SOUTH],
  [-17.4, -57, 3, NORTH], [-17.7, -64.2, 4, null], [-15.7, -49.5, 2, SOUTH], [-18.4, -67.2, 3, NORTH],
  [16.2, 62.5, 4, SOUTH], [15.2, 54.5, 3, null], [17.8, 67.4, 2, NORTH], [14.6, 47.5, 2, SOUTH],
  [27.6, 102, 3, SOUTH], [30.2, 112, 2, null], [33.3, 124, 4, SOUTH], [37.5, 140, 2, null],
  [17.6, 149.8, 3, SOUTH], [23.4, 149.6, 4, SOUTH], [27.3, 149.8, 2, null],
  [39, 190, 3, null], [42.2, 206, 2, NORTH], [50, 190, 3, SOUTH], [15, 186, 2, null], [15, 204, 1, NORTH],
  [-34.2, -118, 2, null], [-53, -200, 2, null],
  [14.15, -24, 2, 'wall'], [14.15, -52, 3, 'wall'], [14.15, -97, 2, 'wall'], [-14.35, 31, 2, 'wall'], [14.15, -139, 1, 'wall'],
];
/** People with an arm up for a cab: { x, z, side: -1 west | 1 east, up(t) }. Filled by buildWalkers; nothing depends on it. */
export const HAILERS = [];

// ---------------------------------------------------------------------------------------------------------
// Things people do while they stand

const TALK = ['talkA', 'talkB', 'talkC', 'talkD', 'talkE', 'talkE'], HEAR = ['listen', 'listen', 'nodAlong', 'nodAlong', 'stand2', 'stand3', 'stand4', 'foldArms', 'waitShift'], SEE = ['look', 'look2', 'look3', 'lookUp', 'lookUp'];
/** First thing done at a stop of this kind (it has a beginning and an end), then what fills the rest of the time. */
const LEAD = { shoe: ['tieShoe'], bag: ['checkBag'], lost: ['checkBag', 'patPockets', 'patPockets'], found: ['shrug', 'scratch'], tick: ['yawn', 'stretch', 'scratch', 'sneeze', 'neckRoll', 'fixHair', 'fixCoat'], greet: ['waveHi', 'waveHi', 'waveBig'], map: ['readMap'], snack: ['eatSnack'], drink: ['drink'], limber: ['limber'], hail: ['hail', 'hail2'], signs: ['pointSign', 'stretch', 'scratch', null, null, null] };
const FILL = {
  light: ['stand', 'stand2', 'stand3', 'stand4', 'waitShift', 'waitShift', 'waitWatch', 'waitLight', 'waitLight', 'waitLight', 'waitHands', 'look2', 'tapFoot', 'tapFoot', 'rub', 'foldArms', 'yawn', 'scratch', 'checkBag', 'phoneCall', 'patPockets', 'neckRoll', 'fixHair', 'fixCoat', 'stampCold', 'nodAlong', 'drink'],
  signs: ['look', 'look', 'look2', 'look3', 'lookUp', 'lookUp', 'photo', 'photo', 'lowPhoto', 'film', 'selfie', 'stand2', 'waitShift', 'waitHands', 'readMap', 'drink'],
  shop: ['window', 'window', 'window', 'look2', 'stand3', 'foldArms', 'waitShift', 'fixHair', 'fixCoat', 'eatSnack'], lean: ['wallLean'], shoe: ['stand', 'stand2', 'waitShift'], bag: ['stand3', 'waitWatch', 'look2'], lost: ['waitShift', 'stand3', 'look2'], found: ['look2', 'waitShift', 'stand'],
  tick: ['stand', 'stand2', 'waitShift'], greet: ['laugh', 'talkA', 'listen', 'talkC', 'stand2'], hail: ['hail', 'hail2', 'waitLight', 'tapFoot', 'waitWatch'], phone: ['phoneCall', 'phoneCall', 'phone'],
  map: ['look2', 'look3', 'lookUp', 'scratch', 'waitShift'], snack: ['crumbs', 'crumbs', 'look2', 'stand2', 'waitShift'], drink: ['stand2', 'look2', 'waitShift', 'neckRoll'], limber: ['drink', 'neckRoll', 'stand2', 'stampCold'],
};
// Somebody with a cup or a stick has one hand less. They get a table of their own: what others do -> what they do instead, and as().at the end puts the right name on it.
const HAT = Symbol('hat'), AS = Symbol('as'), WALKS = (m) => ['walk' + m, 'walk' + m + 'L', 'walk' + m + 'R', 'startWalk' + m, 'stopWalk' + m];
const INSTEAD = {
  Cup: { stand: 'cupStand', stand2: 'cupWarm', stand3: 'cupStand', stand4: 'cupSip', listen: 'cupWarm', waitShift: 'cupStand', waitHands: 'cupSip', waitLight: 'cupStand', window: 'cupSip', look: 'cupStand', look2: 'cupStand', talkA: 'cupTalk', talkB: 'cupTalk', talkC: 'cupTalk', talkD: 'cupTalk' },
  Cane: { stand: 'caneStand', stand2: 'caneRest', stand3: 'caneStand', stand4: 'caneRest', listen: 'caneRest', waitShift: 'caneStand', waitHands: 'caneRest', waitLight: 'caneRest', window: 'caneRest', look: 'caneStand', look2: 'caneStand', talkA: 'caneTalk', talkB: 'caneTalk', talkC: 'caneTalk', talkD: 'caneTalk' },
};
const tables = new Map();
/** How somebody goes about: their own table of clips, with a cup or a stick in it if they have one. h = 0..1, who carries a cup. */
function manner(person, h) {
  const P = PEOPLE[person], C = P.clips, tags = (LOOKS[person]?.tags || []).join(), mood = P.cane ? 'Cane' : h < .13 && !P.jog ? 'Cup' : '', key = person + mood; let V = tables.get(key); if (V) return V;
  const M = INSTEAD[mood]; V = {}; if (M && Object.values(M).every((k) => k in C) && WALKS(mood).every((k) => k in C)) { for (const k in M) V[k] = C[M[k]]; for (const k of WALKS(mood)) V[k] = C[k]; V[AS] = M; V.mood = 'walk' + mood; } else { Object.assign(V, C); V.mood = null; }
  Object.defineProperty(V, 'mood', { enumerable: false }); V[HAT] = /\bhat\b/.test(tags) && !/bobble|hard|peaked/.test(tags); tables.set(key, V); return V;
}
/** Things that go with what they wear. */
function manners(person) { const t = (LOOKS[person]?.tags || []).join(), o = []; if (/glasses/.test(t) && !/sunglasses/.test(t)) o.push('fixGlasses', 'fixGlasses'); if (/headphones/.test(t)) o.push('groove', 'groove', 'groove', 'dance3'); if (/camera/.test(t)) o.push('photo', 'lowPhoto', 'lowPhoto'); if (PEOPLE[person].jog) o.push('limber', 'limber', 'neckRoll', 'drink'); if (/long .*hair|curl|ponytail|\bbob\b/.test(t)) o.push('fixHair'); return o; }
/** The last word on a frame: the right clip for what they carry, and the thing itself. */
function carry(w, C) { const M = C[AS], at = w.at; w.at = (t, out, cam) => { at(t, out, cam); if (M) { out.clip = M[out.clip] || out.clip; if (out.clip2) out.clip2 = M[out.clip2] || out.clip2; } w.holds = holding(out); }; return w; }
const some = (C, names, last, rnd, or) => { const f = names.filter((k) => k === null || (k in C && k !== last)); return f.length ? f[Math.floor(rnd() * f.length)] : or ? some(C, or, last, rnd) : 'stand'; };
/** One clip for d seconds from t on. v = tempo, p0 = where in the clip it begins. */
const beat = (C, clip, t, d, v, p0 = 0) => ({ clip, t, d, len: C[clip].dur * v, once: !!C[clip].once, p0, fade: .45, yaw: 0, gx: 0, gy: 0, gz: 0, gk: 0 });

/** Somebody alone: `span` seconds of things to do, never the same twice running. */
function doing(C, kind, span, rnd, own = []) {
  const list = [], pool = (kind === 'lean' ? FILL.lean : [...(FILL[kind] || FILL.light), ...own]).filter((k) => k in C); let t = 0, last = null;
  const add = (clip, d, v) => { list.push(beat(C, clip, t, d, v)); t += d; last = clip; };
  if (LEAD[kind]) { const k = some(C, LEAD[kind], null, rnd); if (k && k !== 'stand' && C[k].dur * .9 <= span) { const v = Math.min(.94 + rnd() * .14, span / C[k].dur); add(k, C[k].dur * v, v); } }
  while (span - t > .02) {
    const left = span - t, fit = pool.filter((k) => k !== last && (!C[k].once || C[k].dur * .95 <= left)), clip = fit.length ? fit[Math.floor(rnd() * fit.length)] : pool.length && !C[pool[0]].once ? pool[0] : 'stand', c = C[clip], v = .92 + rnd() * .16;
    let d = Math.min(left, c.dur * v * (!c.once && c.dur < 4.5 && rnd() < .6 ? 2 : 1)); if (!c.once && left - d < 2.2) d = left; add(clip, d, c.once ? d / c.dur : v);
  }
  return list;
}

const SCENES = { talk: { say: 6, laugh: 1.1, hush: 1.4, point: .5, show: .5, tell: .55, map: .4, dance: .3 }, signs: { hush: 4.5, point: 1, say: 2.2, laugh: .5, show: 1, map: .7, dance: .35 }, shop: { hush: 3, point: 1.2, say: 2.2, laugh: .4, tell: .5 } };
/**
 * People who belong together, for `span` seconds: one talks and the others listen, they laugh at the same thing, look where one of them points, go quiet, and somebody
 * else begins. spots: [{ x, z, yaw, lean }]. away: [{ m, t0, t1 }] = somebody is off for a while. Returns a list of beats for each.
 */
function chat(Cs, spots, span, rnd, kind, away = [], see = null) {
  const n = Cs.length, L = Cs.map(() => []), said = Cs.map(() => null), W = SCENES[kind] || SCENES.talk; let t = 0, voice = -1, was = '';
  const put = (m, clip, d, who = -1, at = null) => {
    const C = Cs[m]; if (spots[m].lean && 'wallLean' in C) clip = 'wallLean'; if (!(clip in C)) clip = 'stand'; let c = C[clip], v = .92 + rnd() * .16; if (c.once && c.dur * .72 > d) { clip = 'stand'; c = C.stand; }
    const list = L[m], p = list[list.length - 1], e = beat(C, clip, t, d, v); if (c.once && e.len > d) e.len = d; if (p && p.clip === clip && !c.once && !p.once) { e.len = p.len; e.p0 = (p.p0 + p.d / p.len) % 1; }
    e.fade = .35 + rnd() * .5; const S = spots[m], q = who >= 0 ? spots[who] : at; if (q) { e.gx = q.x; e.gz = q.z; e.gy = who >= 0 ? CURB + 1.58 : q.y; e.gk = who >= 0 ? .85 : .9; const a = wrap(Math.atan2(q.x - S.x, q.z - S.z) - S.yaw); e.yaw = S.lean ? 0 : Math.max(-.75, Math.min(.75, a)) * .5; }
    if (c.once && d - e.len > 1.6) { const rest = d - e.len; e.d = e.len; list.push(e); const f = beat(C, some(C, KIN.stand, null, rnd), t + e.d, rest, .92 + rnd() * .16); f.yaw = e.yaw; f.gx = e.gx; f.gy = e.gy; f.gz = e.gz; f.gk = e.gk; list.push(f); } else list.push(e);
  };
  while (span - t > .02) {
    let lim = span - t, leaver = -1, back = -1; for (const a of away) { if (a.t0 > t + .01 && a.t0 - t < lim) { lim = a.t0 - t; leaver = a.m; } if (a.t1 > t + .01 && a.t1 - t < lim) { lim = a.t1 - t; leaver = -1; } if (Math.abs(a.t1 - t) < .01) back = a.m; }
    const here = []; for (let m = 0; m < n; m++) if (!away.some((a) => a.m === m && t >= a.t0 - .01 && t < a.t1 - .01)) here.push(m);
    let is = 'hush'; if (here.length > 1) { let sum = 0; for (const k in W) sum += W[k]; let q = rnd() * sum; for (const k in W) if ((q -= W[k]) <= 0) { is = k; break; } if (is === was && is !== 'say') is = is === 'hush' ? 'say' : 'hush'; }
    if (back >= 0 && here.length > 1) is = 'hello'; if (leaver >= 0 && lim < 3.4) is = here.length > 1 ? 'bye' : 'hush'; was = is;
    let d = is === 'laugh' ? 3 + rnd() * 1.6 : is === 'hello' ? 2.4 : is === 'point' ? 3.4 + rnd() * 1.4 : is === 'show' ? 4 + rnd() * 2.5 : is === 'map' ? 10.4 : is === 'tell' ? 5.4 : is === 'dance' ? 6 + rnd() * 5 : 4 + rnd() * 4.5, talk = null;
    if (is === 'say') { const can = here.filter((m) => m !== voice), v = rnd() < .22 && here.includes(voice) ? voice : can[Math.floor(rnd() * can.length)]; voice = v; talk = said[v] = some(Cs[v], TALK, said[v], rnd, ['waitHands', 'waitShift', 'look']); d = Math.max(3, Math.min(10, Cs[v][talk].dur * (.85 + rnd() * .25) * (rnd() < .25 ? 1.9 : 1))); }
    if (is === 'bye' || lim - d < 2.6) d = lim;
    const lead = here.includes(voice) ? voice : here[0], mark = is === 'point' ? see || sightFor(spots[here[0]].x, spots[here[0]].z, spots[here[0]].yaw, 1.5, rnd()) : null, first = here[Math.floor(rnd() * here.length)];
    for (let m = 0; m < n; m++) {
      if (!here.includes(m)) { put(m, 'stand', d); continue; } const C = Cs[m], p = L[m][L[m].length - 1], other = m === lead ? here[(here.indexOf(m) + 1 + Math.floor(rnd() * Math.max(1, here.length - 1))) % here.length] : lead, eye = other === m ? -1 : other;
      if (is === 'say') { if (m === voice) put(m, talk, d, eye); else put(m, p && HEAR.includes(p.clip) && rnd() < .5 ? p.clip : some(C, HEAR, p?.clip, rnd), d, voice); }
      else if (is === 'laugh') put(m, rnd() < .86 ? some(C, ['laugh'], null, rnd) : some(C, ['applaud', 'listen'], null, rnd), d, eye);
      else if (is === 'point' && mark) put(m, m === first ? some(C, ['pointSign'], null, rnd, ['point']) : some(C, SEE, p?.clip, rnd), d, -1, mark);
      else if (is === 'show') put(m, m === first ? some(C, ['selfie', 'photo'], p?.clip, rnd, ['film']) : some(C, ['laugh', 'waveHi', 'listen', 'stand2'], p?.clip, rnd), d, m === first ? eye : first);
      else if (is === 'map') put(m, m === first ? some(C, ['readMap'], null, rnd) : some(C, ['nodAlong', 'listen', 'look2', 'stand3'], p?.clip, rnd), d, m === first ? -1 : first); // one unfolds it, the others wait to hear where they are
      else if (is === 'tell') put(m, m === lead ? some(C, ['whisper'], null, rnd) : some(C, ['listen', 'nodAlong'], p?.clip, rnd), d, eye);
      else if (is === 'dance') put(m, some(C, ['dance3', 'groove', 'groove', 'nodAlong', 'applaud'], p?.clip, rnd), d, eye); // music from somewhere
      else if (is === 'hello') put(m, rnd() < .6 || m === back ? some(C, ['tipHat' in C && C[HAT] ? 'tipHat' : 'waveHi', 'waveHi', 'waveBig'], null, rnd) : some(C, HEAR, null, rnd), d, m === back ? eye : back);
      else if (is === 'bye') put(m, m === leaver || rnd() < .45 ? some(C, [C[HAT] ? 'tipHat' : 'waveHi', 'waveHi', 'waveBig', 'blowKiss'], null, rnd) : some(C, HEAR, null, rnd), d, m === leaver ? eye : leaver);
      else { const k = some(C, kind === 'signs' ? FILL.signs : kind === 'shop' ? FILL.shop : FILL.light, p?.clip, rnd), up = see && rnd() < .7; put(m, k, d, !up && rnd() < .3 ? eye : -1, up ? see : null); }
    }
    t += d;
  }
  return L;
}

const phaseOf = (e, v) => (e.once ? Math.min(.9999, v / e.len) : (e.p0 + v / e.len) % 1), eyes = { yaw: 0, x: 0, y: 0, z: 0, k: 0 };
/** Show a list of beats at u seconds. Everything melts into the next; round = the list bites its own tail. What the eyes do is left in `eyes`. */
function play(out, list, u, round, end) {
  let lo = 0, hi = list.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (list[m].t <= u) lo = m; else hi = m; }
  const e = list[lo], v = Math.max(0, u - e.t), left = e.t + e.d - u, p = lo ? list[lo - 1] : round ? list[list.length - 1] : null; out.clip = e.clip; out.phase = phaseOf(e, v);
  if (v < e.fade) { out.clip2 = p ? p.clip : 'stand'; out.phase2 = p ? phaseOf(p, p.d + v) : 0; out.mix = 1 - smooth(v / e.fade); } else if (!round && lo === list.length - 1 && end - u < .45) { out.clip2 = 'stand'; out.phase2 = 0; out.mix = 1 - smooth((end - u) / .45); }
  eyes.yaw = e.yaw + ((p ? p.yaw : 0) - e.yaw) * (1 - smooth(v / 1.1)); eyes.x = e.gx; eyes.y = e.gy; eyes.z = e.gz; eyes.k = e.gk * smooth(v / .5) * smooth(left / .4);
}
/** Nothing left over from the last person. */
function tidy(out) { out.clip = 'stand'; out.phase = 0; out.clip2 = null; out.phase2 = 0; out.mix = 0; out.lean = 0; out.pin = false; out.gazeK = 0; }
function gaze(out, g, x, y, z, k) { if (k < .02) return; g.x = x; g.y = y; g.z = z; out.gaze = g; out.gazeK = k > 1 ? 1 : k; }
/** Small steps while turning on the spot: q 0..1 through the turn, a = how far. */
function shuffle(out, mood, q, a) { out.clip = 'stand'; out.phase = 0; out.clip2 = mood; out.phase2 = clamp(q) * (a > 1.6 ? .999 : .5); out.mix = Math.min(.6, a * .45) * Math.sin(PI * clamp(q)); }
/** Some people look back at whoever stands before them. */
function notice(out, g, cam, t, seed) {
  if (!cam || out.gazeK > .3) return; const dx = cam.x - out.x, dz = cam.z - out.z, d = dx * dx + dz * dz; if (d > 22 || d < .1 || Math.sin(out.yaw) * dx + Math.cos(out.yaw) * dz < .2 * Math.sqrt(d)) return;
  const slot = Math.floor(t / 5), v = t - slot * 5; if (chance(seed + 7, slot) > .28 + .4 * chance(seed, 5)) return; gaze(out, g, cam.x, cam.y, cam.z, .9 * smooth(v / .6) * smooth((4.4 - v) / .8) * smooth((4.7 - Math.sqrt(d)) / 1.2));
}

// ---------------------------------------------------------------------------------------------------------
// Feet

const F = { d: 0, pace: 1, busy: false };
/** From standing to standing over d metres in T seconds. J of those metres are made in a short hurry right after setting off. */
function stretch(C, mood, cruise, size, d, T, J = 0) {
  const Mood = mood[0].toUpperCase() + mood.slice(1), go = 'start' + Mood, halt = 'stop' + Mood, G = C[go], E = C[halt], K = G.pace; let a1 = G.dist * size, a2 = E.dist * size; const fit = Math.min(1, d * .8 / (a1 + a2)); a1 *= fit; a2 *= fit;
  const V = (d - J + (K - 1) * (a1 + a2)) / T, T1 = K * a1 / V, T2 = K * a2 / V, run = d - a1 - a2, st = C[cruise].stride * size, quick = 'jog' in C ? 'jog' : C[AS] ? cruise : 'run', q = (run - J + J * .3) / st, n = Math.max(0, Math.round(q - .5)), f = (n + .5) / Math.max(q, .05) / st;
  return { d, T, V, K, a1, a2, T1, T2, T3: T - T2, G, E, k1: a1 / G.dist, k2: a2 / E.dist, go, halt, mood, cruise, quick, J, xl: Math.max(3, J * 1.25), rb: f, rj: f * .3, w1: 0, w2: 0, p1: 0, p2: 0 };
}
/** Where the feet are u seconds after setting off: metres in F.d, clip and phase in out. Distance is the master, so every footfall is read off the metres covered. */
function foot(g, u, out) {
  const K = g.K; F.pace = 1; F.busy = false;
  if (u < g.T1) { const q = clamp(u / g.T1); F.d = g.G.travel(q) * g.k1; F.pace = q * (6 - 2 * K + 3 * (K - 2) * q) / K; out.clip = g.go; out.phase = q; return; }
  if (u >= g.T3) { const q = clamp((u - g.T3) / g.T2), r = 1 - q; F.d = g.d - g.a2 + g.E.travel(q) * g.k2; F.pace = r * (6 - 2 * K + 3 * (K - 2) * r) / K; out.clip = g.halt; out.phase = q; return; }
  const x = u - g.T1, y = g.T3 - u, b = smooth(x / 5) * smooth(y / 5), m = g.V * x + b * (.15 * Math.sin(g.w1 * x + g.p1) + .055 * Math.sin(g.w2 * x + g.p2)); let j = 0, hurry = 0;
  if (g.J) { const q = clamp(x / g.xl); j = g.J * smooth(q); hurry = smooth(6 * q * (1 - q) * g.J / g.xl * 1.1); }
  F.d = g.a1 + m + j; out.clip = g.cruise; out.phase = m * g.rb + j * g.rj;
  if (hurry > .01) { out.clip2 = g.quick; out.phase2 = out.phase; out.mix = hurry; F.busy = true; F.pace = 1 + hurry * .7; }
  else if (g.cruise !== g.mood) { F.busy = true; const e = Math.min(x, y); if (e < .7) { out.clip2 = g.mood; out.phase2 = out.phase; out.mix = 1 - smooth(e / .7); } }
}

// ---------------------------------------------------------------------------------------------------------
// A day on the loop

const read = (S, arr, s) => { const q = s <= 0 ? 0 : Math.min(S.N - 1e-4, s / S.h), k = Math.floor(q); return arr[k] + (arr[k + 1] - arr[k]) * (q - k); };
/** Level pavement on a straight bit of the path, or null. */
function spot(S, s) {
  if (s < 10 || s > S.D - 10) return null; for (const o of [-2, -1, 0, 1, 2]) if (Math.abs(read(S, S.Y, s + o) - CURB) > .002) return null; const yaw = read(S, S.A, s);
  if (Math.abs(read(S, S.A, s + 2) - read(S, S.A, s - 2)) > .25 || Math.abs(read(S, S.A, s + 9) - read(S, S.A, s - 9)) > .5) return null; return { x: read(S, S.X, s), z: read(S, S.Z, s), yaw };
}
/** Something to stop for between lo and hi metres. lat = metres to the left of the path, face = where they look, phi = how far a party turns with it. */
function occasion(S, lo, hi, rnd, used, party) {
  if (hi - lo < 10) return null; const C = PEOPLE.man.clips;
  for (let go = 0; go < 14; go++) {
    const s = lo + rnd() * (hi - lo), q = spot(S, s); if (!q) continue; const sin = Math.sin(q.yaw), cos = Math.cos(q.yaw), can = [], add = (kind, w, o) => can.push({ w: w / (1 + 2.5 * (used[kind] || 0)), kind, s, lat: 0, face: q.yaw, phi: 0, min: 5, max: 11, tuck: 0, see: null, ...o });
    const W = wallAt(q.x, q.z), c = W ? -(cos * W.nx - sin * W.nz) : 0, sg = Math.sign(c), near = GROUPS.some((g) => g[3] === 'wall' && Math.hypot(g[0] - q.x, g[1] - q.z) < 7);
    if (W && Math.abs(c) > .93 && !near) { add('shop', 3, { lat: sg * (W.d - .82), face: q.yaw + sg * H, phi: sg * H, min: 6, max: 16 }); if (!party && 'wallLean' in C) add('lean', 1.1, { lat: sg * (W.d - .58), face: q.yaw - sg * H, phi: 0, min: 12, max: 28, tuck: .35 }); }
    const see = sightFor(q.x, q.z, q.yaw, 2, rnd()); if (see) add('signs', 3, { face: Math.atan2(see.x - q.x, see.z - q.z), phi: wrap(Math.atan2(see.x - q.x, see.z - q.z) - q.yaw), min: 5, max: 15, see });
    if (Math.abs(q.x) > 7.6 && Math.abs(q.x) < 12.6 && Math.abs(cos) > .93 && !STREETS.some((k) => Math.abs(k.z - q.z) < k.half + 5)) { const e = q.x < 0 ? -1 : 1, l = (e * -1) * (Math.abs(q.x) - (e < 0 ? 7.35 : 6.35)) / cos; add('hail', 1, { lat: l, face: e < 0 ? H + .5 : -H - .5, phi: Math.sign(l) * H, min: 9, max: 20 }); }
    for (const g of GROUPS) { if (g[3] === 'wall' || party) continue; const dx = g[0] - q.x, dz = g[1] - q.z, f = dx * sin + dz * cos, l = dx * cos - dz * sin; if (Math.abs(f) < 2 && Math.abs(l) > 1.9 && Math.abs(l) < 6) { const lat = Math.sign(l) * Math.max(0, Math.abs(l) - 1.8); add('greet', 3.5, { lat, face: Math.atan2(g[0] - q.x - cos * lat, g[1] - q.z + sin * lat), min: 6, max: 17, see: { x: g[0], y: CURB + 1.6, z: g[1] } }); break; } }
    if (party) add('talk', 3, { min: 6, max: 15, phi: 0, face: q.yaw + (rnd() - .5) * .6 }); else {
      add('shoe', 1.1, { lat: -.45, min: 4.6, max: 7 }); add('phone', 1.1, { lat: -.5, face: q.yaw - .5, min: 7, max: 18 }); add('bag', .8, { lat: -.3, min: 4.4, max: 8 }); add('tick', .9, { min: 3.4, max: 6 }); add('map', .8, { lat: -.4, min: 10.6, max: 17 }); add('snack', .8, { lat: -.45, min: 9.6, max: 19 }); add('drink', .5, { lat: -.3, min: 6, max: 10 }); if (s - lo > 13) add('back', .9, { far: 9 + rnd() * Math.min(5, s - lo - 12) });
    }
    let sum = 0; for (const k of can) sum += k.w; let r = rnd() * sum; for (const k of can) if ((r -= k.w) <= 0) { used[k.kind] = (used[k.kind] || 0) + 1; return k; } return can[can.length - 1];
  }
  return null;
}

/**
 * One way to live through the plan. The stops at the lights stay where and when they are; between them there is time to spare (the wait at the next light gets
 * shorter) or to be won back (a quicker step afterwards). Returns [{ t, T, s0, s1, dir, J, lat0, lat1, W, rest }], each a stretch on foot and the stop after it.
 */
function itinerary(S, plan, rel, rnd, used, party, slow = false) {
  const P = plan.m * CYCLE, legs = plan.legs, n = legs.length, out = [], lit = rel.length > 0, jog = !slow && 'jog' in PEOPLE.man.clips && 'jog' in PEOPLE.woman.clips; // nobody with a stick is made to run
  // At the lights a few set off a moment early, once the last cars are through; others dream on and have to hurry over.
  const slip = legs.map((g, i) => { const q = rnd(), k = rnd(); if (!lit || !i) return 0; const idle = g.t - legs[i - 1].t - legs[i - 1].T; return slow ? 0 : q < .05 && idle > 5 ? -1.1 - k : q > .86 && g.d > 70 ? 3 + 3.2 * k : 0; });
  legs.forEach((g, i) => {
    const V = (g.d + EASE) / g.T, late = slip[i], end = i < n - 1 ? legs[i + 1].t + slip[i + 1] : P, s1 = g.s + g.d, spare = 4; let t = g.t + late, s = g.s, J = late > 0 ? V * late : 0, lat = 0, phi = 0, v = V, from = g.s + (J ? 45 : 16);
    for (const k of rel) if (k.s < s1 - 1 && k.s > g.s - 1) from = Math.max(from, k.s + k.need + 4); // any kerb they cross on the way has to be reached in time
    const go = (to, T, at, turned, rest, W, kind) => { out.push({ t, T, s0: s, s1: to, dir: to < s ? -1 : 1, J, lat0: lat, lat1: at, phi0: phi, phi1: turned, W, rest: { kind, ...rest } }); t += T + W; s = to; lat = at; phi = turned; J = 0; };
    for (let e = 0; e < 3; e++) {
      if (rnd() > .88 - e * .2) break; const o = occasion(S, from, s1 - 16, rnd, used, party); if (!o) break; const T1 = (o.s - s - J + EASE) / v, db = s1 - o.s, Tb = (db + EASE) / v, b = o.kind === 'back', walkBack = b ? (o.far + EASE) / V : 0;
      const lo = b ? 6 + walkBack + o.far / V : o.min, top = jog && !party && db > 25 && db < 120 && rnd() < .28 ? 2.35 : V * 1.2, gain = Math.max(0, Tb - (db + EASE) / Math.max(v, top)), over = end - spare - t - T1 - Tb; let hold = b ? lo + rnd() * 2 : lo + rnd() * (o.max - lo);
      if (over + gain < lo) continue; hold = Math.min(hold, over + gain); let nv = v; if (hold > over) { nv = Math.max(v, (db + EASE) / (Tb - (hold - over))); if (nv > V * 1.22 && nv < 2 && !slow) nv = 2 + rnd() * .3; }
      if (b) { const a = 3.4; go(o.s, T1, -.2, 0, {}, a, 'lost'); go(o.s - o.far, walkBack, -.2, 0, {}, hold - a - walkBack - o.far / nv, 'found'); } else go(o.s, T1, o.lat, o.phi, { face: o.face, tuck: o.tuck, see: o.see }, hold, o.kind);
      v = nv; from = s + (b ? o.far : 0) + 26; if (nv > V * 1.3) break;
    }
    const T = (s1 - s - J + EASE) / v; go(s1, T, 0, 0, lit ? { sway: (rnd() - .5) * .5 } : { see: null }, Math.max(0, end - t - T), lit ? 'light' : 'signs');
  });
  // How everybody turns: arriving, looking, leaving again.
  out.forEach((g, i) => {
    const r = g.rest, W = g.W, next = out[i + 1], y0 = read(S, S.A, g.s1) + (g.dir < 0 ? PI : 0), leave = next ? read(S, S.A, next.s0) + (next.dir < 0 ? PI : 0) : y0, time = (a) => (Math.abs(a) < .15 ? 0 : Math.min(1.5, .45 + .33 * Math.abs(a)));
    let see = r.see; if (r.kind === 'signs' && !see) { see = sightFor(read(S, S.X, g.s1), read(S, S.Z, g.s1), y0, 1.6, rnd()); r.see = see; if (see) r.face = Math.atan2(see.x - read(S, S.X, g.s1), see.z - read(S, S.Z, g.s1)); }
    let face = y0 + (r.face === undefined ? r.sway || 0 : wrap(r.face - y0)), y1 = face + wrap(leave - face), t1 = time(face - y0), t2 = time(y1 - face); if (W < 2.4 || t1 + t2 > W * .75) { face = y0; y1 = y0 + wrap(leave - y0); t1 = 0; t2 = Math.min(time(y1 - y0), W * .8); r.tuck = 0; }
    Object.assign(r, { W, y0, face, y1, t1, t2, in1: Math.max(.01, Math.min(W * .4, Math.max(t1, .5))), out1: Math.max(.01, Math.min(W * .4 + t2 * .5, Math.max(t2, .5))), tuck: r.tuck || 0 });
    if (W < .8) r.in1 = r.out1 = 1; r.still = W < .8;
  });
  return out;
}

/** Where member k of a party stands beside the path: side metres to the left and deep metres ahead, turned with phi. Fills O. */
const O = { x: 0, z: 0 };
function beside(me, yaw, phi, lat) { const s = Math.sin(yaw), c = Math.cos(yaw), cp = Math.cos(phi), sp = Math.sin(phi), l = lat + me.side * cp + me.deep * sp, f = me.deep * cp - me.side * sp; O.x = c * l + s * f; O.z = -s * l + c * f; return O; }

const GLANCE = 8, TALKS = 5.5; // seconds: at most one glance in each, and how long one of a pair keeps the word
/**
 * One person on their loop. at(t, out, cam) is the person; `loop` the path as even samples and `day` where at() last found them on it: s metres along, lat metres
 * to the left of it, yaw of the path there, still = standing. Distance is the master: the walk's phase, and so every footfall, is read off the metres covered since the last stop.
 * On top of that come slow changes of pace, a slight drift within their own strip, glances, and corners taken head first.
 * me = { side, deep, mate: { side, deep } of whoever they talk to or null, seed: of the party, first }.
 */
function walker(person, S, days, hop, P, laps, from, seed, size, me, sway, mood) {
  const { N, h, X, Y, Z, A } = S, C = me.C, { o1, o2 } = sway, busy = mood === 'walkPhone', nod = { x: 0, y: 0, z: 0 }, now = { s: 0, day: 0, leg: 0, lat: 0, yaw: 0, still: false };
  const heading = (s) => read(S, A, s), has = (k) => (k in C ? k : null), glances = {}; for (const day of days) for (const g of day) glances[g.cruise] ||= [has(g.cruise + 'L'), has(g.cruise + 'R'), has(g.cruise + 'Up')];
  const w = { person, holds: null, home: null, party: me.mate !== null, day: now, loop: { D: S.D, period: P, X, Y, Z, A, h, N } };
  w.at = (t, out, cam) => {
    const since = t - from; let lap = Math.floor(since / P), u = since - lap * P; lap = ((lap % laps) + laps) % laps; const day = (lap * hop) % days.length, legs = days[day];
    let lo = 0, hi = legs.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (legs[m].t <= u) lo = m; else hi = m; }
    const g = legs[lo], r = g.rest, dir = g.dir; u -= g.t; if (u < 0) u = 0; tidy(out); out.s = size; const resting = u >= g.T; let d = g.d; if (!resting) { foot(g, u, out); d = F.d; }
    const s = g.s0 + dir * d, q = s <= 0 ? 0 : s / h; let k = Math.floor(q); if (k > N - 1) k = N - 1; if (k < 0) k = 0; const f = q - k, yaw = A[k] + (A[k + 1] - A[k]) * f; now.s = s; now.day = day; now.leg = lo;
    // Aside to whatever they stop for, and back into their strip.
    const a = clamp(d / g.R), b = clamp((d - g.d + g.R) / g.R), i0 = 1 - smooth(a), i1 = smooth(b), lat = g.lat0 * i0 + g.lat1 * i1, slope = (g.lat1 * 6 * b * (1 - b) - g.lat0 * 6 * a * (1 - a)) / g.R, phi = g.phi0 * i0 + g.phi1 * i1; beside(me, yaw, phi, lat); now.lat = lat; now.yaw = yaw; now.still = resting;
    out.x = X[k] + (X[k + 1] - X[k]) * f + O.x; out.z = Z[k] + (Z[k + 1] - Z[k]) * f + O.z; out.y = Y[k] + (Y[k + 1] - Y[k]) * f;
    if (resting) {
      const v = u - g.T, x = smooth(v / r.in1), y = 1 - smooth((r.W - v) / r.out1), turned = r.still ? 0 : 1; out.yaw = r.y0 + ((r.face - r.y0) * x + (r.y1 - r.face) * y) * turned;
      if (v < r.t1) shuffle(out, g.mood, v / r.t1, Math.abs(r.face - r.y0)); else if (v > r.W - r.t2) shuffle(out, g.mood, (v - r.W + r.t2) / r.t2, Math.abs(r.y1 - r.face));
      else if (!g.list.length) { out.phase = r.W > .01 ? (.5 - .5 * Math.cos(clamp(v / r.W) * TAU)) * Math.min(.4, r.W / 13) : 0; } // a breath in, and off again
      else {
        play(out, g.list, v - r.t1, false, g.span); out.yaw += eyes.yaw * smooth((v - r.t1) / .6) * smooth((r.W - r.t2 - v) / .6); if (eyes.k > 0) gaze(out, nod, eyes.x, eyes.y, eyes.z, eyes.k); else if (r.see) gaze(out, nod, r.see.x, r.see.y, r.see.z, .85 * smooth((v - r.t1) / .8) * smooth((r.W - r.t2 - v) / .6));
      }
      if (r.tuck) { const k1 = smooth((v - r.t1) / .8) * smooth((r.W - r.t2 - v) / .8); out.x -= Math.sin(r.face) * r.tuck * k1; out.z -= Math.cos(r.face) * r.tuck * k1; out.pin = k1 > .5; }
      notice(out, nod, cam, t, seed); return;
    }
    out.yaw = yaw + (dir < 0 ? PI - Math.atan(slope) : Math.atan(slope));
    // A little aside and back, turning into it; nothing near the stops.
    const e = smooth(d / 4) * smooth((g.d - d) / 4), drift = e * (.085 * Math.sin(s * .21 + o1) + .05 * Math.sin(s * .47 + o2)), pace = F.pace;
    out.x += Math.cos(yaw) * drift; out.z -= Math.sin(yaw) * drift; out.yaw += e * dir * (.018 * Math.cos(s * .21 + o1) + .0235 * Math.cos(s * .47 + o2));
    // Corners: the body leans in, a little.
    const bend = (heading(s + .4) - heading(s - .4)) / .8, lean = -.032 * g.V * g.V * pace * pace * bend * dir; out.lean = lean > .08 ? .08 : lean < -.08 ? -.08 : lean;
    if (F.busy || u < g.T1 || u >= g.T3) return;
    // The head turns first, a good metre before the feet. On the straight there is time to look about, and to talk.
    const x = u - g.T1, edge = smooth(x / .7) * smooth((g.T3 - u) / .7), ahead = heading(s + 1.1 * dir) - yaw, turn = Math.abs(ahead), c = smooth((turn - .25) / .6), G = glances[g.cruise]; let mix = 0;
    if (c > 0) { mix = c * .8; out.clip2 = ahead > 0 ? G[0] : G[1]; }
    else if (me.mate) {
      const ms = me.mate.side - me.side, slot = Math.floor(t / TALKS), v = t - slot * TALKS, word = chance(me.seed, slot), mine = me.first ? word < .46 : word > .54, left = ms * dir > 0, k1 = smooth(v / .6) * smooth((TALKS - v) / .6) * edge;
      if (mine) { const n = left ? 'walkTalkL' : 'walkTalkR'; out.clip2 = n in C ? n : left ? G[0] : G[1]; mix = .85 * k1; } else if (chance(me.seed + 9, slot) < .6) { out.clip2 = left ? G[0] : G[1]; mix = .45 * k1; }
      if (mix > .02) { const n0 = O.x, n1 = O.z, m = beside(me.mate, yaw, phi, lat); gaze(out, nod, out.x + m.x - n0, out.y + 1.58, out.z + m.z - n1, (mine ? .8 : .6) * k1 * smooth((v - .3) / .5)); }
    } else {
      const n = Math.floor(x / GLANCE), id = n + lap * 64 + lo * 32, v = x - n * GLANCE;
      if (chance(seed, id) < .62) {
        const at = .4 + chance(seed + 1, id) * 2.2, hold = 1 + chance(seed + 2, id) * 2, way = chance(seed + 3, id);
        mix = smooth((v - at) / .6) * (1 - smooth((v - at - .6 - hold) / .9)) * (.65 + .35 * chance(seed + 4, id)) * (1 - smooth(turn / .25));
        out.clip2 = way < (busy ? .7 : .30) ? G[2] : way < (busy ? .85 : .65) ? G[0] : G[1];
      }
    }
    mix *= edge; if (mix > .002 && out.clip2) { out.phase2 = out.phase; out.mix = mix; } else out.clip2 = null; notice(out, nod, cam, t, seed);
  };
  return carry(w, C);
}

// ---------------------------------------------------------------------------------------------------------
// People who stand about

const ROUND = 480; // seconds before a group repeats; divides the world clock evenly
const HOURS = [[112, 246], [246, 368], [386, 476]]; // when somebody may leave a group for a while; at all other times everyone is at home
/** Open pavement with nothing standing on it, as far as the map itself knows. */
function open(x, z) {
  if (groundY(x, z) !== CURB || isRoad(x - 1, z) || isRoad(x + 1, z) || isRoad(x, z - 1) || isRoad(x, z + 1) || onSteps(x, z, 1.3)) return false; for (const k in BUILDINGS) if (outside(BUILDINGS[k].poly, x, z) < 1) return false;
  for (const p of PLAZAS) if (outside(p.poly, x, z) < .6) return false; for (const k in STATUES) if (Math.hypot(STATUES[k].x - x, STATUES[k].z - z) < 2.8) return false; return !(x > RECRUIT.x0 - 1.2 && x < RECRUIT.x1 + 1.2 && z > RECRUIT.z0 - 1.2 && z < RECRUIT.z1 + 1.2);
}
/** A place for one more, or to look from, and a clear line there. own = the group they come from. */
function errand(home, own, sets, rnd) {
  const line = (x, z) => { const L = Math.hypot(x - home.x, z - home.z), n = Math.ceil(L / .5); for (let i = 1; i <= n; i++) { const X = home.x + (x - home.x) * i / n, Z = home.z + (z - home.z) * i / n; if (i / n * L > .8 && !open(X, Z)) return false; if (i / n * L > .9) for (const g of sets) for (const p of g.spots) if (p !== home && Math.hypot(p.x - X, p.z - Z) < (i === n ? .62 : .5)) return false; } return true; };
  const others = sets.filter((g) => g !== own && g.face !== 'wall' && Math.hypot(g.x - home.x, g.z - home.z) < 11); // friends first
  for (const g of others) if (rnd() < .7) for (let i = 0; i < 8; i++) { const a = Math.atan2(home.x - g.x, home.z - g.z) + (rnd() - .5) * 2, R = g.R + .3 + rnd() * .15, x = g.x + Math.sin(a) * R, z = g.z + Math.cos(a) * R; if (Math.hypot(x - home.x, z - home.z) > 3.4 && line(x, z)) return { x, z, yaw: Math.atan2(g.x - x, g.z - z), kind: 'greet', see: { x: g.x, y: CURB + 1.58, z: g.z } }; }
  for (let i = 0; i < 14; i++) { const a = rnd() * TAU, R = 3.6 + rnd() * 3.6, x = home.x + Math.sin(a) * R, z = home.z + Math.cos(a) * R; if (!line(x, z)) continue; const see = sightFor(x, z, a, 1.8, rnd()); return { x, z, yaw: see ? Math.atan2(see.x - x, see.z - z) : a, kind: see ? 'signs' : ['phone', 'phone', 'bag', 'map', 'snack', 'drink'][Math.floor(rnd() * 6)], see }; }
  return null;
}
const spin = (a) => (Math.abs(a) < .1 ? .3 : .45 + .33 * Math.abs(a));
/** There and back again, with every turn in between. */
function trip(C, mood, size, home, to, t0, room, rnd, own) {
  const L = Math.hypot(to.x - home.x, to.z - home.z), way = Math.atan2(to.x - home.x, to.z - home.z), V = 1.05 + rnd() * .3, T = (L + EASE) / V, there = wrap(to.yaw - way), back = way + PI, a = spin(PI), stay = Math.min(room - 2 * T - 4 * a - 1, 9 + rnd() * 34); if (stay < 5) return null;
  const y1 = way + there, y2 = y1 + wrap(back - y1), y3 = y2 + wrap(home.yaw - y2), go = stretch(C, mood, mood, size, L, T), b = spin(y1 - way), c = spin(y2 - y1), d = spin(y3 - y2), t1 = t0 + a + T + b + stay + c + T + d;
  return { t0, t1, home, to, way, y1, y2, y3, go, a, b, c, d, stay, list: doing(C, to.kind, stay, rnd, own), mood, y0: home.yaw };
}
/** One of a group: at home, or off for a while. */
function stander(person, C, home, list, trips, size, seed) {
  const nod = { x: 0, y: 0, z: 0 }, y = groundY(home.x, home.z), w = { person, holds: null, home: [home.x, home.z], group: seed };
  const walked = (g, v, x0, z0, yaw, out) => { foot(g, v, out); out.x = x0 + Math.sin(yaw) * F.d; out.z = z0 + Math.cos(yaw) * F.d; out.yaw = yaw; };
  w.at = (t, out, cam) => {
    const u = ((t % ROUND) + ROUND) % ROUND; tidy(out); out.s = size; out.x = home.x; out.z = home.z; out.y = y;
    for (const q of trips) if (u >= q.t0 && u < q.t1) {
      let v = u - q.t0; const A = q.to, T = q.go.T;
      if (v < q.a) { const s = smooth(v / q.a), e = wrap(q.way - q.y0); if (v < .4) { play(out, list, u, true, ROUND); out.mix = 1 - smooth(v / .4); } else shuffle(out, q.mood, (v - .4) / Math.max(.05, q.a - .4), Math.abs(e)); out.yaw = q.y0 + e * s; return; } v -= q.a;
      if (v < T) { walked(q.go, v, home.x, home.z, q.way, out); notice(out, nod, cam, t, seed); return; } v -= T; out.x = A.x; out.z = A.z;
      if (v < q.b) { shuffle(out, q.mood, v / q.b, Math.abs(q.y1 - q.way)); out.yaw = q.way + (q.y1 - q.way) * smooth(v / q.b); return; } v -= q.b;
      if (v < q.stay) { play(out, q.list, v, false, q.stay); out.yaw = q.y1; if (A.see) gaze(out, nod, A.see.x, A.see.y, A.see.z, .85 * smooth(v / .8) * smooth((q.stay - v) / .6)); notice(out, nod, cam, t, seed); return; } v -= q.stay;
      if (v < q.c) { shuffle(out, q.mood, v / q.c, Math.abs(q.y2 - q.y1)); out.yaw = q.y1 + (q.y2 - q.y1) * smooth(v / q.c); return; } v -= q.c;
      if (v < T) { walked(q.go, v, A.x, A.z, q.y2, out); return; } v -= T; out.x = home.x; out.z = home.z; shuffle(out, q.mood, v / q.d, Math.abs(q.y3 - q.y2)); out.yaw = q.y2 + (q.y3 - q.y2) * smooth(v / q.d); return;
    }
    play(out, list, u, true, ROUND); out.yaw = home.yaw + eyes.yaw; if (home.lean) out.pin = true; if (eyes.k > 0) gaze(out, nod, eyes.x, eyes.y, eyes.z, eyes.k); notice(out, nod, cam, t, seed);
  };
  return carry(w, C);
}

// ---------------------------------------------------------------------------------------------------------
// The crowd itself

// [corners, how many go one way round, how many the other]. Busiest round 45th-46th and One Times Square.
const routes = () => [
  [block(WEST, EAST, -87, -7), 3, 2], [block(WEST, EAST, -73, 7), 1, 2], [block(WEST, EAST, -7, 87), 1, 1], [block(WEST, EAST, 7, 73), 1, 0],
  [block(WEST, EAST, -167, -73), 1, 1], [block(WEST, EAST, -233, -153), 1, 0], [block(WEST, EAST, 87, 167), 1, 1], [block(WEST, EAST, 153, 228), 1, 1],
  [block(EAST, BE, 87, 153), 1, 1], [block(EAST, MIDS, 167, 228), 2, 1], [block(MIDS, BE, 167, 228), 0, 1], [block(MIDS, BE, 87, 153), 1, 0],
  [block(BW, WEST, -153, -87), 1, 1], [block(MIDN, WEST, -153, -87), 1, 0], [block(BW, MIDN, -233, -167), 1, 0],
  [side(45, WEST, -94.5), 1, 1], [side(46, WEST, -94.5), 1, 0], [side(47, WEST, -94.5), 0, 1], [side(44, WEST, -94.5), 1, 0],
  [side(45, EAST, 100), 1, 0], [side(46, EAST, 100), 0, 1], [side(44, BE, 100), 1, 0], [side(43, BE, 100), 0, 1],
];

/** Where people go running: blocks with no crossing in them. */
const RUNS = () => [[block(EAST, BE, 87, 153), false], [block(MIDS, BE, 87, 153), true], [block(EAST, MIDS, 167, 228), true], [block(BW, WEST, -153, -87), false]];

const MOODS = ['walk', 'walkEasy', 'walkBrisk', 'walkHeavy', 'walkProud', 'walkPockets', 'walkPhone', 'walkLight', 'walkCold'];

/** Outfits dealt like cards: every look of a person comes round once before any returns, and never close behind itself. Has its own dice, so the routes stay as they are. */
function wardrobe(seed) {
  const pick = rng(seed), all = (base) => Object.keys(LOOKS).filter((k) => k.split('#')[0] === base && PEOPLE[k] && !LOOKS[k].rare), piles = {};
  /** how: 'jog' = somebody dressed for it; 'quick' = anybody but those with a stick. */
  return (base, how = '') => {
    const p = piles[base] ||= { cards: all(base), next: [], last: [] }; if (!p.cards.length) return base;
    if (!p.next.length) { // shuffle; the last ones worn go to the bottom
      const c = p.cards.slice(); for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(pick() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
      p.next = [...c.filter((k) => p.last.includes(k)), ...c.filter((k) => !p.last.includes(k))];
    }
    let i = p.next.length - 1; if (how === 'jog') { const j = all(base).filter((k) => PEOPLE[k].jog); if (j.length) return j[Math.floor(pick() * j.length)]; } else if (how === 'quick' && PEOPLE[p.next[i]].cane && i) i--;
    const kind = p.next.splice(i, 1)[0]; p.last.push(kind); if (p.last.length > 4) p.last.shift(); return kind;
  };
}

/** One, two or three people who walk a loop together. k = how many light cycles they are ahead of the plan. */
function party(S, plan, rel, k, n, deal, moodFor, id, rnd, run = false) {
  const P = plan.m * CYCLE, laps = DAY / plan.m, from = plan.start - k * CYCLE, used = {}, seed = id * 8 + 11, hop = chance(seed, 3) < .5 ? 1 : 2, sway = { o1: rnd() * TAU, o2: rnd() * TAU, w1: TAU / (11 + rnd() * 6), w2: TAU / (5.5 + rnd() * 2), p1: rnd() * TAU, p2: rnd() * TAU };
  const who = Array.from({ length: n }, () => deal(rnd() < .5 ? 'man' : 'woman', run ? 'jog' : plan.V > 1.28 ? 'quick' : '')), Cs = who.map((p, i) => manner(p, chance(seed + i, 41))), extra = who.map(manners), slow = who.some((p) => PEOPLE[p].cane), moods = who.map((p, i) => Cs[i].mood || moodFor(p, plan.V)), sizes = who.map((p) => (PEOPLE[p].size || 1) + (rnd() - .5) * .024), tired = who.map(() => n === 1 && plan.V < 1.32 && rnd() < .1),
    habit = who.map((p, i) => { const C = Cs[i], tags = (LOOKS[p]?.tags || []).join(), k = rnd(); if (/Phone|Cup|Cane/.test(moods[i])) return moods[i]; if (run) return 'jog'; const w = tired[i] ? 'walkTired' : /backpack/.test(tags) ? (k < .45 ? 'walkStrap' : '') : /headphones/.test(tags) && n === 1 ? 'walkBop' : n > 1 ? '' : plan.V < 1.32 && k < .14 ? 'walkHandsBehind' : k < .22 ? 'walkArms' : k < .32 ? 'walkStrut' : ''; return w in C ? w : moods[i]; }); // how they go once they are under way: worn out, a thumb behind the strap, hands on the back
  const seats = n === 1 ? [{ side: 0, deep: 0, mate: null, seed, first: true }] : [{ side: 0, deep: 0, mate: { side: .68, deep: 0 }, seed, first: true }, { side: .68, deep: 0, mate: { side: 0, deep: 0 }, seed, first: false }, { side: .34, deep: -.86, mate: { side: 0, deep: 0 }, seed: seed + 3, first: false }].slice(0, n);
  const hails = [], own = who.map(() => []);
  for (let d = 0; d < 3; d++) {
    const day = itinerary(S, plan, rel, rnd, used, n > 1, slow), mine = who.map(() => []);
    for (const g of day) {
      const r = g.rest, span = g.W - r.t1 - r.t2, L = Math.abs(g.s1 - g.s0), v = (L - g.J + EASE) / g.T; let lists = null;
      if (span > 2.2) {
        if (n === 1) lists = [doing(Cs[0], run && r.kind !== 'signs' ? 'limber' : r.kind, span, rnd, extra[0])]; else if (r.kind === 'hail') lists = Cs.map((C, i) => doing(C, i ? 'light' : 'hail', span, rnd));
        else { const yaw = read(S, S.A, g.s1), x = read(S, S.X, g.s1), z = read(S, S.Z, g.s1), spots = seats.map((me) => { const o = beside(me, yaw, g.phi1, g.lat1); return { x: x + o.x, z: z + o.z, yaw: r.face }; }); lists = chat(Cs, spots, span, rnd, r.kind === 'signs' ? 'signs' : r.kind === 'shop' ? 'shop' : 'talk', [], r.see); }
      }
      if (r.kind === 'hail' && 'hail' in Cs[0]) { const a = g.t + g.T + r.t1, x = read(S, S.X, g.s1), z = read(S, S.Z, g.s1), o = beside(seats[0], read(S, S.A, g.s1), g.phi1, g.lat1); hails.push({ x: x + o.x, z: z + o.z, side: x < 0 ? -1 : 1, up(t) { const u = t - from, lap = Math.floor(u / P), v = u - lap * P; return v >= a && v < a + span && (((lap % laps) + laps) % laps * hop) % 3 === d; } }); }
      who.forEach((_, i) => {
        const C = Cs[i], cruise = C[AS] ? habit[i] : v > 1.95 && 'jog' in C ? 'jog' : v > plan.V * 1.09 ? ('hurryLate' in C && !run && rnd() < .6 ? 'hurryLate' : 'walkBrisk') : habit[i];
        const w = stretch(C, moods[i], cruise, sizes[i], L, g.T, g.J); Object.assign(w, { t: g.t, s0: g.s0, dir: g.dir, lat0: g.lat0, lat1: g.lat1, phi0: g.phi0, phi1: g.phi1, W: g.W, rest: r, span: Math.max(.01, span), list: lists ? lists[i] : [], R: Math.max(.5, Math.min(Math.max(9, 2.4 * Math.max(Math.abs(g.lat0), Math.abs(g.lat1))), L * .45)), w1: sway.w1, w2: sway.w2, p1: sway.p1, p2: sway.p2 }); mine[i].push(w);
      });
    }
    mine.forEach((legs, i) => own[i].push(legs));
  }
  return { list: who.map((p, i) => walker(p, S, own[i], hop, P, laps, from, seed + i, sizes[i], { ...seats[i], C: Cs[i] }, sway, moods[i])), hails };
}

export function buildWalkers({ low = false } = {}) {
  const deal = wardrobe(77), rnd = rng(1904), units = [], recent = []; let slot = 0, id = 0;
  /** A mood that is natural at speed V, and not one of the last three handed out. */
  const moodFor = (person, V) => {
    const C = PEOPLE[person].clips; let best = 'walk', score = -1;
    for (const m of MOODS) { const q = (C[m].stride / C[m].dur - V) / .15, s = Math.exp(-q * q) * (.35 + rnd()); if (s > score && !recent.includes(m)) { score = s; best = m; } }
    recent.push(best); if (recent.length > 3) recent.shift(); return best;
  };
  for (const [verts, one, two] of routes()) for (let i = 0; i < one + two; i++) {
    const gold = (slot * .618034) % 1, path0 = trace(verts, .27, 0, false), lights = path0.stops.length > 0;
    const f = lights ? .27 + .68 * gold : .74 + .22 * gold, path = trace(verts, f, (slot % 3) * .42, i >= one);
    const want = 1.50 - .40 * gold + (rnd() - .5) * .08; slot++; // the quick ones keep to the open middle, the slow ones to the outside, so nobody has to walk through anybody
    let s0, plan, rel = [];
    if (lights) {
      s0 = path.stops[0].s; rel = path.stops.map((s) => ({ s: s.s - s0, need: s.need })); plan = timeCrossing(path.D, rel, want, .4 + rnd() * 1.8);
    } else {
      s0 = rnd() * path.D; // pause on pavement, inside the square
      for (let k = 0; k < 400; k++, s0 += 1.7) { const p = path.at(s0), a = path.at(s0 - 1.5), b = path.at(s0 + 1.5); if (Math.abs(p[0]) < 58 && [p, a, b].every((q) => groundY(q[0], q[1]) === CURB)) break; }
      s0 %= path.D; plan = timeStroll(path.D, want, rnd() * CYCLE);
    }
    if (!plan) continue;
    // One path shared by m parties, each a whole number of light cycles apart, so they can never meet themselves.
    const S = sample(path, s0);
    for (let k = 0; k < plan.m; k++) { const q = rnd(), n = f > .62 && q < .06 ? 3 : f > .5 && q < .34 ? 2 : 1; units.push(party(S, plan, rel, k, n, deal, moodFor, id, rnd)); id += n; }
  }
  // Out for a run: round one block, on the open side of the pavement, never over a street.
  for (const [verts, back] of RUNS()) {
    const path = trace(verts, .985, .1, back), s0 = path.D * .13, plan = path.stops.length ? null : timeStroll(path.D, 2.55, rnd() * CYCLE, 2.2, 3.0); if (!plan) continue;
    units.push(party(sample(path, s0), plan, [], Math.floor(rnd() * plan.m), 1, deal, moodFor, id++, rnd, true));
  }

  // The groups: first everybody's place, then who goes where, then what they do together.
  const lean = 'wallLean' in PEOPLE.man.clips && 'wallLean' in PEOPLE.woman.clips, sets = GROUPS.map(([cx, cz, n, face]) => {
    const turn = rnd() * TAU, R = n === 2 ? .46 : n === 3 ? .6 : .72, spots = [];
    for (let i = 0; i < n; i++) {
      let x, z, yaw, back = false;
      if (face === 'wall') { back = lean && i % 2 === 0; x = cx + (rnd() - .5) * .16; z = cz + (i - (n - 1) / 2) * .86 + (rnd() - .5) * .14; yaw = (cx > 0 ? -1 : 1) * H + (rnd() - .5) * .9; if (back) { x = Math.sign(cx) * (15 - .23); yaw = (cx > 0 ? -1 : 1) * H; } }
      else if (face) {
        const a = Math.atan2(face[0] - cx, face[1] - cz), across = (i - (n - 1) / 2) * .84, deep = (i % 2 ? -.34 : .16) + (rnd() - .5) * .24;
        x = cx + Math.cos(a) * across + Math.sin(a) * deep; z = cz - Math.sin(a) * across + Math.cos(a) * deep; yaw = a + (rnd() - .5) * .55;
      } else {
        const a = turn + i / n * TAU + (rnd() - .5) * .35, q = R * (.94 + rnd() * .16); x = cx + Math.sin(a) * q; z = cz + Math.cos(a) * q; yaw = a + PI + (rnd() - .5) * .3;
      }
      spots.push({ x, z, yaw, lean: back });
    }
    return { x: cx, z: cz, R, face, spots, see: Array.isArray(face) ? { x: face[0], y: 24, z: face[1] } : null };
  });
  const still = sets.map((g, gi) => {
    const n = g.spots.length, who = g.spots.map(() => deal(rnd() < .5 ? 'man' : 'woman')), Cs = who.map((p, m) => manner(p, g.spots[m].lean ? 1 : chance(6000 + gi * 8 + m, 41) * .7)), extra = who.map(manners), sizes = who.map((p) => (PEOPLE[p].size || 1) + (rnd() - .5) * .024), moods = who.map((p, m) => Cs[m].mood || moodFor(p, 1.2)), trips = who.map(() => []), away = []; let last = -1;
    for (const [a, b] of HOURS) {
      if (rnd() > .78) continue; let t = a + rnd() * 30;
      for (let go = 0; go < 3 && b - t > 42; go++) { const can = g.spots.map((_, m) => m).filter((m) => !g.spots[m].lean && (n === 1 || m !== last)); if (!can.length) break; const m = can[Math.floor(rnd() * can.length)], to = errand(g.spots[m], g, sets, rnd), q = to && trip(Cs[m], moods[m], sizes[m], g.spots[m], to, t, b - t, rnd, extra[m]); if (!q) { t += 6; continue; } trips[m].push(q); away.push({ m, t0: q.t0, t1: q.t1 }); last = m; t = q.t1 + 14 + rnd() * 30; }
    }
    const lists = chat(Cs, g.spots, ROUND, rnd, g.see ? 'signs' : 'talk', away, g.see);
    return { list: who.map((p, m) => { for (const q of trips[m]) { let e = lists[m][0]; for (const k of lists[m]) if (k.t <= q.t0 - .02) e = k; q.y0 = g.spots[m].yaw + e.yaw; } return stander(p, Cs[m], g.spots[m], lists[m], trips[m], sizes[m], 6000 + gi * 8 + m); }), hails: [] };
  });

  // Thin evenly down to the head count this machine should carry; who belongs together stays together.
  const thin = (U, n) => { let all = 0, owed = 0, had = 0; for (const u of U) all += u.list.length; if (all <= n) return U; return U.filter((u) => { const c = u.list.length; owed += c * n / all; if (owed < c * .5 || had + c > n) return false; owed -= c; had += c; return true; }); };
  const flat = (U) => U.flatMap((u) => u.list), stay = flat(thin(still, low ? 32 : 76)), go = thin(units, (low ? 100 : 212) - stay.length);
  if (!low || !HAILERS.length) { HAILERS.length = 0; for (const u of go) HAILERS.push(...u.hails); }
  return [...flat(go), ...stay];
}
