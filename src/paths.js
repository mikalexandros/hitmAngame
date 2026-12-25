// WHO WALKS WHERE. Closed routes along the pavements, plazas and crosswalks, worked out once at start-up.
// After that every person is a pure function of the shared clock: no simulation, nothing to send over the network.
import { LANES, STREETS, AVE, CURB, CYCLE, WALK, crossZ, groundY } from './layout.js';
import { rng } from './kit.js';
import { PEOPLE } from './people.js';
import { LOOKS } from './game/looks.js'; // adds man#1.., woman#1.. to PEOPLE

const STEP = .25, DAY = 3600; // metres between path samples, light cycles per clock wrap
const SETOFF = 1.4, EASE = 2.8; // metres of walking lost by setting off, and by setting off plus stopping
const VMIN = 1.02, VMAX = 1.58, PAVE = 1.2;
const smooth = (x) => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
/** A fixed random number 0..1 for two whole numbers: the same on every machine, nothing to remember. */
const chance = (a, b) => { let h = Math.imul(a ^ Math.imul(b + 1, 0x9e3779b1), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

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
function timeStroll(D, want, start) {
  let best = null, score = 1e9;
  for (let m = 1; m <= 12; m++) if (DAY % m === 0) for (let pause = 6; pause <= 30; pause += 3) {
    const T = m * CYCLE - pause, V = (D + EASE) / T; if (V < VMIN || V > VMAX) continue;
    const s = Math.abs(V - want) * 40 + Math.abs(pause - 13) * .15; if (s < score) { score = s; best = { start, V, m, idle: pause, legs: [{ t: 0, s: 0, d: D, T }] }; }
  }
  return best;
}

// Things people do while they stand. All of these clips begin and end in one and the same pose, so they simply follow each other.
const AT_LIGHT = ['stand', 'waitShift', 'waitShift', 'waitWatch', 'waitLight', 'waitLight', 'waitHands', 'look'];
const AT_SIGNS = ['look', 'look', 'look', 'waitShift', 'stand', 'waitHands'];
const IN_TALK = ['stand', 'stand', 'waitShift', 'waitShift', 'waitHands', 'look', 'waitWatch'];

/** Fill `span` seconds with whole clips from the pool, never the same twice running, hurried or stretched as little as possible. Too short a wait gives []. */
function pastime(person, span, pool, rnd) {
  const C = PEOPLE[person].clips; let best = [], score = 1e9, total = 1;
  for (let go = 0; go < 10; go++) {
    const list = []; let sum = 0;
    while (span - sum > 4.4) {
      const last = list.length ? list[list.length - 1].clip : null, fit = pool.filter((k) => k !== last && C[k].dur <= (span - sum) * 1.25); if (!fit.length) break;
      const clip = fit[Math.floor(rnd() * fit.length)]; list.push({ clip, t: sum, d: C[clip].dur }); sum += C[clip].dur;
    }
    const s = list.length ? Math.abs(Math.log(span / sum)) : 1e8; if (s < score) { score = s; best = list; total = sum; }
  }
  const k = span / total; for (const e of best) { e.t *= k; e.d *= k; } return best;
}
function wait(out, list, span, u) {
  out.clip2 = null; out.phase2 = 0; out.mix = 0; out.lean = 0;
  if (!list.length) { out.clip = 'stand'; out.phase = span > .01 ? (.5 - .5 * Math.cos(u / span * Math.PI * 2)) * Math.min(.4, span / 13) : 0; return; } // a breath in, and off again
  let i = list.length - 1; while (i > 0 && list[i].t > u) i--;
  out.clip = list[i].clip; out.phase = Math.min(.99999, (u - list[i].t) / list[i].d);
}

/**
 * Whole strides between stops, so every start and stop falls on the right foot. The person's height (within 4.5 %) takes up the difference,
 * because a taller person has a longer stride: feet stay exactly where they are put. Stops move by a hand's width at most or so.
 */
function fitStrides(D, legs, fixed, stride, wish) {
  const L = legs.length; let best = { size: 1, marks: [...legs.map((g) => g.s), D] }, score = 1e9;
  for (let n = Math.ceil((D / 1.045 - L * fixed) / stride); n <= (D / .955 - L * fixed) / stride; n++) {
    const size = D / (L * fixed + n * stride), marks = [0]; let left = n, off = 0;
    for (let i = 1; i < L; i++) {
      const k = Math.max(1, Math.min(left - (L - i), Math.round(((legs[i].s - marks[i - 1]) / size - fixed) / stride))); left -= k;
      marks.push(marks[i - 1] + size * (fixed + k * stride)); off = Math.max(off, Math.abs(marks[i] - legs[i].s));
    }
    marks.push(D); const s = off * 6 + Math.abs(size - wish) * 8; if (s < score) { score = s; best = { size, marks }; }
  }
  return best;
}

const GLANCE = 8; // seconds: at most one glance in each
/**
 * One person on their loop. Distance is the master: the walk's phase, and so every footfall, is read off the metres covered since the last stop.
 * On top of that come slow changes of pace, a slight drift within their own strip, glances, and corners taken head first.
 */
function walker(person, S, plan, shift, pool, mood, seed, rnd) {
  const { N, h, D, X, Y, Z, A } = S, { start } = plan, P = plan.m * CYCLE, laps = DAY / plan.m, n = plan.legs.length;
  const C = PEOPLE[person].clips, Mood = mood[0].toUpperCase() + mood.slice(1), go = 'start' + Mood, halt = 'stop' + Mood, toL = mood + 'L', toR = mood + 'R', toUp = mood + 'Up';
  const G = C[go], H = C[halt], K = G.pace, stride = C[mood].stride, { size, marks } = fitStrides(D, plan.legs, G.dist + H.dist + stride / 2, stride, .965 + rnd() * .07), a1 = G.dist * size, a2 = H.dist * size;
  const legs = plan.legs.map((g, i) => {
    const d = marks[i + 1] - marks[i], V = (d + (K - 1) * (a1 + a2)) / g.T, T1 = K * a1 / V, T2 = K * a2 / V, W = Math.max(0, (i < n - 1 ? plan.legs[i + 1].t : P) - g.t - g.T);
    return { t: g.t, s: marks[i], d, T: g.T, V, T1, T2, W, rest: pastime(person, W, pool, rnd) };
  });
  const w1 = 2 * Math.PI / (11 + rnd() * 6), w2 = 2 * Math.PI / (5.5 + rnd() * 2), p1 = rnd() * 6.3, p2 = rnd() * 6.3, o1 = rnd() * 6.3, o2 = rnd() * 6.3, busy = mood === 'walkPhone';
  const heading = (s) => { const q = Math.min(N - 1e-4, Math.max(0, s / h)), k = Math.floor(q); return A[k] + (A[k + 1] - A[k]) * (q - k); };
  return {
    person,
    at(t, out) {
      const since = t - start + shift; let lap = Math.floor(since / P), u = since - lap * P; lap = ((lap % laps) + laps) % laps;
      let i = n - 1; while (i > 0 && legs[i].t > u) i--;
      const g = legs[i], V = g.V, T3 = g.T - g.T2; u -= g.t;
      let d, pace = 1; // pace: share of full walking speed
      out.s = size; out.clip2 = null; out.phase2 = 0; out.mix = 0; out.lean = 0;
      if (u < g.T1) { const q = u / g.T1; d = G.travel(q) * size; pace = q * (6 - 2 * K + 3 * (K - 2) * q) / K; out.clip = go; out.phase = q; }
      else if (u < T3) {
        const x = u - g.T1, b = smooth(x / 5) * smooth((T3 - u) / 5), m = V * x + b * (.15 * Math.sin(w1 * x + p1) + .055 * Math.sin(w2 * x + p2));
        d = a1 + m; out.clip = mood; out.phase = m / (stride * size);
      } else if (u < g.T) { const q = (u - T3) / g.T2, r = 1 - q; d = g.d - a2 + H.travel(q) * size; pace = r * (6 - 2 * K + 3 * (K - 2) * r) / K; out.clip = halt; out.phase = q; }
      else { d = g.d; wait(out, g.rest, g.W, u - g.T); }
      const s = g.s + d, q = s / h; let k = Math.floor(q); if (k > N - 1) k = N - 1; const f = q - k, yaw = A[k] + (A[k + 1] - A[k]) * f;
      out.x = X[k] + (X[k + 1] - X[k]) * f; out.z = Z[k] + (Z[k + 1] - Z[k]) * f; out.y = Y[k] + (Y[k + 1] - Y[k]) * f; out.yaw = yaw;
      if (u >= g.T) return;
      // A little aside and back, turning into it; nothing near the stops.
      const e = smooth(d / 4) * smooth((g.d - d) / 4), aside = e * (.085 * Math.sin(s * .21 + o1) + .05 * Math.sin(s * .47 + o2));
      out.x += Math.cos(yaw) * aside; out.z -= Math.sin(yaw) * aside; out.yaw += e * (.018 * Math.cos(s * .21 + o1) + .0235 * Math.cos(s * .47 + o2));
      // Corners: the body leans in, a little.
      const bend = (heading(s + .4) - heading(s - .4)) / .8, lean = -.032 * V * V * pace * pace * bend; out.lean = lean > .06 ? .06 : lean < -.06 ? -.06 : lean;
      if (u < g.T1 || u >= T3) return;
      // The head turns first, a good metre before the feet. On the straight there is time to look about.
      const x = u - g.T1, edge = smooth(x / .7) * smooth((T3 - u) / .7), ahead = heading(s + 1.1) - yaw, turn = Math.abs(ahead), c = smooth((turn - .25) / .6);
      let mix = 0;
      if (c > 0) { mix = c * .8; out.clip2 = ahead > 0 ? toL : toR; }
      else {
        const w = Math.floor(x / GLANCE), id = w + lap * 64 + i * 32, v = x - w * GLANCE;
        if (chance(seed, id) < .62) {
          const from = .4 + chance(seed + 1, id) * 2.2, hold = 1 + chance(seed + 2, id) * 2, way = chance(seed + 3, id);
          mix = smooth((v - from) / .6) * (1 - smooth((v - from - .6 - hold) / .9)) * (.65 + .35 * chance(seed + 4, id)) * (1 - smooth(turn / .25));
          out.clip2 = way < (busy ? .7 : .30) ? toUp : way < (busy ? .85 : .65) ? toL : toR;
        }
      }
      mix *= edge; if (mix > .002) { out.phase2 = out.phase; out.mix = mix; } else out.clip2 = null;
    },
  };
}

const ROUND = 96; // seconds before someone standing repeats; divides the world clock evenly
function stander(person, x, z, yaw, pool, o, size, rnd) {
  const y = groundY(x, z), list = pastime(person, ROUND, pool, rnd);
  return { person, at(t, out) { out.x = x; out.z = z; out.y = y; out.yaw = yaw; out.s = size; wait(out, list, ROUND, (t + o * ROUND) % ROUND); } };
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

const MOODS = ['walk', 'walkEasy', 'walkBrisk', 'walkHeavy', 'walkProud', 'walkPockets', 'walkPhone', 'walkLight', 'walkCold'];
const SOUTH = [24, 173], NORTH = [-22.6, -169]; // the two stacks of screens that close the square
// Loose groups, clear of every ribbon: [x, z, how many, what they face]. No target = talking together. 'wall' = in a row by a shopfront.
const GROUPS = [
  [-26.6, -124.2, 3, SOUTH], [-22.4, -123.7, 2, null], [-18.6, -124.3, 3, SOUTH],
  [-17.4, -57, 3, NORTH], [-17.7, -64.2, 4, null], [-15.7, -49.5, 2, SOUTH], [-18.4, -67.2, 3, NORTH],
  [16.2, 62.5, 4, SOUTH], [15.2, 54.5, 3, null], [17.8, 67.4, 2, NORTH], [14.6, 47.5, 2, SOUTH],
  [27.6, 102, 3, SOUTH], [30.2, 112, 2, null], [33.3, 124, 4, SOUTH], [37.5, 140, 2, null],
  [17.6, 149.8, 3, SOUTH], [23.4, 149.6, 4, SOUTH], [27.3, 149.8, 2, null],
  [39, 190, 3, null], [42.2, 206, 2, NORTH], [50, 190, 3, SOUTH], [15, 186, 2, null], [15, 204, 1, NORTH],
  [-34.2, -118, 2, null], [-53, -200, 2, null],
  [14.15, -24, 2, 'wall'], [14.15, -52, 3, 'wall'], [14.15, -97, 2, 'wall'], [-14.35, 31, 2, 'wall'], [14.15, -139, 1, 'wall'],
];

/** Outfits dealt like cards: every look of a person comes round once before any returns, and never close behind itself. Has its own dice, so the routes stay as they are. */
function wardrobe(seed) {
  const pick = rng(seed), all = (base) => Object.keys(LOOKS).filter((k) => k.split('#')[0] === base && PEOPLE[k] && !LOOKS[k].rare), piles = {};
  return (base) => {
    const p = piles[base] ||= { cards: all(base), next: [], last: [] }; if (!p.cards.length) return base;
    if (!p.next.length) { // shuffle; the last ones worn go to the bottom
      const c = p.cards.slice(); for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(pick() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
      p.next = [...c.filter((k) => p.last.includes(k)), ...c.filter((k) => !p.last.includes(k))];
    }
    const kind = p.next.pop(); p.last.push(kind); if (p.last.length > 4) p.last.shift(); return kind;
  };
}

export function buildWalkers({ low = false } = {}) {
  const deal = wardrobe(77), rnd = rng(1904), walkers = [], standers = [], recent = []; let slot = 0;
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
    let s0, plan, rel;
    if (lights) {
      s0 = path.stops[0].s; rel = path.stops.map((s) => ({ s: s.s - s0, need: s.need })); plan = timeCrossing(path.D, rel, want, .4 + rnd() * 1.8);
    } else {
      s0 = rnd() * path.D; // pause on pavement, inside the square
      for (let k = 0; k < 400; k++, s0 += 1.7) { const p = path.at(s0), a = path.at(s0 - 1.5), b = path.at(s0 + 1.5); if (Math.abs(p[0]) < 58 && [p, a, b].every((q) => groundY(q[0], q[1]) === CURB)) break; }
      s0 %= path.D; plan = timeStroll(path.D, want, rnd() * CYCLE);
    }
    if (!plan) continue;
    // One path shared by m people, each a whole number of light cycles apart, so they can never meet themselves.
    const S = sample(path, s0);
    for (let k = 0; k < plan.m; k++) { const person = deal(rnd() < .5 ? 'man' : 'woman'); walkers.push(walker(person, S, plan, k * CYCLE, lights ? AT_LIGHT : AT_SIGNS, moodFor(person, plan.V), walkers.length * 8 + 11, rnd)); }
  }

  for (const [cx, cz, n, face] of GROUPS) {
    const turn = rnd() * Math.PI * 2, R = n === 2 ? .46 : n === 3 ? .6 : .72;
    for (let i = 0; i < n; i++) {
      let x, z, yaw, main = 'stand';
      if (face === 'wall') { x = cx + (rnd() - .5) * .16; z = cz + (i - (n - 1) / 2) * .86 + (rnd() - .5) * .14; yaw = (cx > 0 ? -1 : 1) * Math.PI / 2 + (rnd() - .5) * .9; main = i % 2 ? 'look' : 'stand'; }
      else if (face) {
        const a = Math.atan2(face[0] - cx, face[1] - cz), across = (i - (n - 1) / 2) * .84, deep = (i % 2 ? -.34 : .16) + (rnd() - .5) * .24;
        x = cx + Math.cos(a) * across + Math.sin(a) * deep; z = cz - Math.sin(a) * across + Math.cos(a) * deep; yaw = a + (rnd() - .5) * .55; main = i === n - 1 && n > 2 ? 'stand' : 'look';
      } else {
        const a = turn + i / n * Math.PI * 2 + (rnd() - .5) * .35, q = R * (.94 + rnd() * .16); x = cx + Math.sin(a) * q; z = cz + Math.cos(a) * q; yaw = a + Math.PI + (rnd() - .5) * .3;
      }
      standers.push(stander(deal(rnd() < .5 ? 'man' : 'woman'), x, z, yaw, main === 'look' ? AT_SIGNS : IN_TALK, rnd(), .965 + rnd() * .07, rnd));
    }
  }

  // Thin evenly down to the head count this machine should carry.
  const thin = (list, n) => (list.length <= n ? list : list.filter((_, i) => Math.floor((i + 1) * n / list.length) > Math.floor(i * n / list.length)));
  const still = thin(standers, low ? 32 : 76);
  return [...thin(walkers, (low ? 100 : 212) - still.length), ...still];
}
