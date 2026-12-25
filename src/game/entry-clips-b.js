// HOW THREE OF THE CLIENTS COME IN: the tough one, the nerd, the old man. Body only; nobody speaks.
// Made with the engine of clients.js, handed over as K so that neither file imports the other. Used from K: clip, footfalls, beat, retime.
//
// Actor space as in clients.js: soles on y = 0, facing +z, +x is their left. Extra fields on a clip, all in metres:
//   stride        gaits: way covered per loop (negative = backwards). Natural speed = stride / dur.
//   hit           phase of the blow, the knock, the moment something leaves the hands
//   starts, ends  named poses that join exactly: ready, down, listen, crouch, under, asleep, bowed. Nothing named = 'stand'.
//                 'gait' = made to be faded into from the walk that comes before.
//   hand          [x, y, z] of what a hand touches or holds; foot = the same for a sole
//   wall          [side, metres]: 1 = the wall is on their left. door = metres to a closed door straight ahead
//   edge          metres to the table edge straight ahead (the usual SPACE.edge). knock = where his head meets it
//   hold, side    marched: his upper arm, the same on the other side. onArm, patHand: the helper is on his right (-1)
const PI = Math.PI, TAU = PI * 2, HALF = PI / 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const bell = (d, w) => Math.exp(-(d * d) / (w * w));
const herm = (a, b, ta, tb, s) => { const s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * ta + (3 * s2 - 2 * s3) * b + (s3 - s2) * tb; };
const EDGE = .24;

/** Smooth way through rows [t, ...values], at rest at both ends, no overshoot. */
function keyed(R) {
  const n = R.length, m = R[0].length - 1, M = R.map((r, i) => Array.from({ length: m }, (_, c) => {
    if (i === 0 || i === n - 1) return 0;
    const a = (r[c + 1] - R[i - 1][c + 1]) / (r[0] - R[i - 1][0]), b = (R[i + 1][c + 1] - r[c + 1]) / (R[i + 1][0] - r[0]); return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  }));
  return (t) => {
    if (t <= R[0][0]) return R[0].slice(1); if (t >= R[n - 1][0]) return R[n - 1].slice(1);
    let i = 0; while (t > R[i + 1][0]) i++;
    const h = R[i + 1][0] - R[i][0], s = (t - R[i][0]) / h; return M[i].map((v, c) => herm(R[i][c + 1], R[i + 1][c + 1], v * h, M[i + 1][c] * h, s));
  };
}

// ───────────────────────── feet ─────────────────────────
// g = { x, z, yaw }: where a sole lies. p = how far the foot is tipped: + up on the ball, - back on the heel.
/** [x, y, z, pitch, yaw, toe] of an ankle over a sole that rolls about its ball or heel. */
const rolled = (D, g, p = 0) => { const z = p < 0 ? D.heel : D.ball, c = Math.cos(p), s = Math.sin(p), o = D.ankleY * s - z * c + z; return [g.x + Math.sin(g.yaw) * o, D.ankleY * c + z * s, g.z + Math.cos(g.yaw) * o, p, g.yaw, Math.max(0, p)]; };
const asFoot = ([x, y, z, pitch, yaw, toe]) => ({ x, y, z, pitch, yaw, toe, gx: x, gz: z, air: 0, up: 0 });
const homeFeet = (C) => C.S.stand.feet.map(([x, z, yaw]) => ({ x: x * C.D.fit.k, z: z * C.D.fit.k, yaw }));

// ───────────────────────── bodies ─────────────────────────
const pad = (L, n) => (L ? L.map((r) => Array.from({ length: n + 1 }, (_, i) => r[i] || 0)) : undefined);
const stance = (C) => { const S = C.S.stand, D = C.D.fit; return { x: S.x * D.k, y: D.ankleY + (D.hipY - D.ankleY) * S.h, z: S.z * D.k, ry: S.ry, rz: S.rz }; };
/** Heights of the hips below were written for the longer legs these three used to have: tough .940, nerd .888, elder .907. This brings them down to the ones they have now, the ankle staying where it is. back = the other way. */
const TALL = { tough: .9400, nerd: .8882, elder: .9068 };
const level = (C, back = false) => { const D = C.D.fit, a = D.ankleY, r = (D.hipY - a) / ((TALL[C.id] || D.hipY) - a), q = back ? 1 / r : r; return (y) => a + (y - a) * q; };
/**
 * Whole-body rows in seconds: [t, x, y, z, rx, ry, rz, then bend, turn and tilt of the spine, and the same of the chest].
 * x, z = the hips on the floor plan, y = height of the hip joints, ry = where the hips face: all absolute. [t] alone = the way they stand.
 * The engine lets the chest undo a turn of the hips; here the chest goes along, so what is written for it is a twist on top.
 */
function frame(C, dur, rows) {
  const s = stance(C), pel = [], tor = [], lev = level(C);
  for (const r of rows) {
    const t = r[0] / dur, v = (i) => r[i] || 0;
    if (r.length < 3) { pel.push([t, 0, 0, 0, 0, 0, 0]); tor.push([t, 0, 0, 0, 0, 0, 0]); continue; }
    const turn = (v(5) - s.ry) / 2;
    pel.push([t, v(1) - s.x, lev(v(2)) - s.y, v(3) - s.z, v(4), v(5) - s.ry, v(6) - s.rz]); tor.push([t, v(7), v(8) + turn, v(9), v(10), v(11) + turn, v(12)]);
  }
  return { pel, tor };
}
/** A clip on the spot, written in seconds. arms = [left, right], live = [leading hand, other hand] as in clients.js. cut = [[was, is], ...]: the same clip without its pauses (retime in clients.js); everything in it, and hit and taps, are still written in the seconds of before. */
function act(K, C, dur, fps, o, more) {
  const at = (L) => (L ? L.map(([t, ...v]) => [t / dur, ...v]) : undefined);
  const sp = {
    dur, once: !o.loop, sat: o.sat || 0, still: o.still, follow: o.follow, wind: o.wind, gaze: pad(at(o.gaze), 3), eyes: pad(at(o.eyes), 3), face: pad(at(o.face), 3), tip: pad(at(o.tip), 3),
    arms: o.arms.map(at), live: o.live, from: o.from, steps: o.steps, plan: o.plan, blink: (o.blink || []).map((b) => b / dur), ...(o.rows ? frame(C, dur, o.rows) : { pel: pad(at(o.pel), 6), tor: pad(at(o.tor), 6) }),
  };
  if (o.shrug) sp.shrug = (ph) => o.shrug(ph * dur); if (o.glasses) sp.glasses = (ph) => o.glasses(ph * dur);
  if (!o.cut) return { ...K.clip(C, sp, fps), ...more };
  const T = K.beat(o.cut), now = { ...more }; if (now.hit != null) now.hit = T.ph(now.hit); if (now.taps) now.taps = now.taps.map(T.ph);
  return { ...K.clip(C, K.retime(sp, T), fps * T.was / T.is), ...now };
}
/** Eyes that stay shut from a to b seconds: blinks laid edge to edge. */
const shut = (a, b) => { const n = Math.max(1, Math.ceil((b - a) / .065)); return Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n); };

/**
 * A way of walking. o.G, o.S, o.stand change the person for this walk only. o.beats = landings in one loop, counted in strides:
 * { i foot, at, swing (part of a stride in the air), dz, dx, lift, yaw }. o.reach = how far ahead of the hips a foot lands, in strides.
 * o.yaw = the whole body turned out of its way. o.hold < 1 lets the pel rows through, for a body that bounces.
 */
function gait(K, C, o, sp, fps, more) {
  const S0 = C.S, G = { ...S0.G, ...o.G }, S = { ...S0, ...o.S, stand: { ...S0.stand, ...o.stand }, G }, D = C.D.fit, k = D.k, T = G.T, n = o.rounds || 1, L = (o.back ? -1 : 1) * G.stride * k;
  const reach = (o.reach ?? .27) + (o.shift || 0), yaw = o.yaw || 0, X = (i) => (i ? -1 : 1) * G.track * k, Y = (i) => (i ? -1 : 1) * G.toeOut + yaw, hold = o.hold ?? 1;
  const beats = o.beats || Array.from({ length: n * 2 }, (_, j) => ({ i: j % 2, at: j / 2 })), steps = [];
  for (let m = -3; m < 4; m++) for (const b of beats) {
    const at = m * n + b.at, t1 = (at + (o.shift || 0)) * T;
    steps.push({ i: b.i, x: X(b.i) + (b.dx || 0) * k, z: L * (at + reach) + (b.dz || 0) * k, yaw: Y(b.i) + (b.yaw || 0), t0: t1 - (b.swing || o.swing || .40) * T, t1, ...(b.lift ? { lift: b.lift } : {}) });
  }
  const from = [0, 1].map((i) => ({ x: X(i), z: L * (-3 * n - 1 + i / 2 + reach), yaw: Y(i) }));
  const all = { dur: T * n, auto: () => hold, slide: L / T, plan: K.footfalls(D, G, from, steps), follow: 0, still: .5, blink: [.4], ...sp, gaze: pad(sp.gaze, 3), eyes: pad(sp.eyes, 3), face: pad(sp.face, 3), tor: pad(sp.tor, 6), pel: pad(sp.pel, 6) };
  return { ...K.clip({ ...C, S }, all, fps), stride: L * n, starts: 'gait', ends: 'gait', ...more };
}

// ───────────────────────── the tough one ─────────────────────────
function tough(C, K) {
  const D = C.D.fit, k = D.k, H = C.poses, G = C.S.G, home = homeFeet(C), s = stance(C), sx = D.at.lUpperArm.x / k;
  // Hands low and open, weight a little down: how she stands when she has just come through a door.
  const RD = { sp: 'h', p: [.10, -.44, .15], f: [-.10, -.90, .45], n: [-1, .05, -.30], pole: [.8, -.1, -1], c: [.60, .72, .40] };
  const unlevel = level(C, true), ready = (t) => [t, s.x, unlevel(s.y - .022), s.z + .006, .035, s.ry, s.rz, .02, 0, 0, .02, 0, 0];

  // ── burst
  const GUARD = { sp: 'c', p: [-.045, -.17, .25], f: [-.35, .80, .35], n: [-1, -.10, -.30], pole: [.8, -1, -.1], c: [1.35, 1.40, .85], lift: .03 };
  const FLING_L = { sp: 'h', p: [.26, -.26, .22], f: [.15, -.10, .95], n: [-1, -.2, 0], pole: [.8, -1, -.3], c: [1.0, 1.1, .6] }, FLING_R = { sp: 'h', p: [.25, -.34, -.18], f: [.20, -.85, -.35], n: [-1, 0, 0], pole: [.6, .2, -1], c: [1.1, 1.2, .7] };
  const back = { x: -.135 * k, z: -.27 * k, yaw: -.30 }, load = K.footfalls(D, G, home, [{ i: 1, ...back, t0: .10, t1: .40 }]);
  const kick = keyed([[.50, ...rolled(D, back)], [.60, ...rolled(D, back, .65)], [.76, -.11, .60, .20, -.25, -.10, .10], [.90, -.06, .82, .84, -1.22, 0, 0], [.98, -.06, .815, .845, -1.20, 0, 0], [1.13, -.10, .55, .34, -.45, -.18, 0], [1.31, ...rolled(D, home[1], -.15)], [1.41, ...rolled(D, home[1])]]);
  const MID = { sp: 'h', p: [.05, -.34, .27], f: [-.30, .20, .90], n: [-1, -.30, 0], pole: [.8, -1, -.2], c: [.50, .70, .40] };

  // ── wounded: the wall is on her left. She turns her back to it, so from then on she faces -x.
  const W = .46, wallAt = (y, z) => ({ sp: 'w', scale: false, p: [W - .020, y, z], f: [0, .80, .60], n: [1, 0, 0], pole: [-.2, -1, -.5], c: [.10, .16, .15], lift: .05 });
  const RIBS = { sp: 'c', p: [-.015, -.315, .135], f: [-.85, .10, -.35], n: [-.30, 0, -1], pole: [1, -.25, -.5], c: [.25, .30, .20], hug: true };
  const KNEE = { sp: 'w', scale: false, p: [0, .52, .12], f: [-.60, -.80, 0], n: [.80, -.60, 0], pole: [.1, -.4, .9], c: [.30, .42, .20], hug: true };
  const down = (t, y = 0) => [t, .320, .106, .010, -.10, -HALF, 0, .07 + y, 0, .02, y * .5, 0, .02], SAT = [-HALF, -.26, .06], satFeet = [{ x: -.13, z: .11, yaw: -1.45 }, { x: -.42, z: -.13, yaw: -1.78 }];
  const v = .86 * k, along = (ph) => { // the palm stays where it is on the wall while she passes, then is moved on
    const q = ph + .66 - Math.floor(ph + .66); if (q < .60) return [0, 0, 0, 0, 0, .26 - v * q];
    const u = (q - .60) / .40, z1 = .26 - v * .60, b = Math.sin(PI * u); return [.10 * b, .12 * b, 0, -.035 * b, .025 * b, herm(z1, .26, -v * .40, -v * .40, u)];
  };

  // ── brawl
  const collar = (y, z) => ({ sp: 'w', scale: false, p: [.020, y, z], f: [-.10, .35, .90], n: [-.60, -.75, .20], pole: [.7, -1, -.1], c: [1.25, 1.30, .80], lift: .06, fwd: .08 });
  const grip = (y, z) => ({ sp: 'w', scale: false, p: [.130, y, z], f: [-.20, -.10, 1], n: [-1, -.10, -.15], pole: [.8, -1, -.2], c: [1.05, 1.15, .70], fwd: .05 });
  const away = (x, y, z) => ({ sp: 'w', scale: false, p: [x, y, z], f: [-.10, .75, .65], n: [0, -.50, .85], pole: [.8, -1, -.1], c: [.05, .12, .20], fwd: .12, lift: .05 });
  const jx = (ph) => .030 * Math.sin(TAU * ph) + .014 * Math.sin(TAU * 3 * ph), jz = (ph) => .022 * Math.sin(TAU * 2 * ph + 1);
  const PALM = { sp: 'c', p: [-sx + .034, -.30, .26], f: [-.22, .30, 1], n: [-1, -.10, -.20], pole: [.9, -1, -.2], c: [.10, .14, .15], hug: true };
  const HIP = (y) => ({ sp: 'r', p: [.150, y, .060], f: [-.02, -1, .15], n: [-1, 0, -.20], pole: [.6, 0, -1], c: [.10, .14, .15], hug: true });
  const brush = (t) => ss(.42, .62, t) * ss(1.62, 1.42, t) * Math.sin(TAU * (t - .45) * 1.7);

  // ── shadow: a closed door in front of her
  const DZ = .34, ON_DOOR = { sp: 'w', scale: false, p: [.27, 1.11, DZ - .020], f: [-.15, 1, 0], n: [0, 0, 1], pole: [.8, -1, -.4], c: [.08, .12, .20] };
  const LOW = { sp: 'h', p: [.10, -.34, .26], f: [-.10, -.10, 1], n: [-.50, -.80, 0], pole: [.8, -1, -.4], c: [.25, .35, .20] }, EASY = { ...RD, p: [.11, -.43, .16], c: [.35, .45, .25] };
  const HUSH = { sp: 'w', scale: false, p: [.44, 1.36, .02], f: [.05, 1, .05], n: [.10, 0, -1], pole: [.5, -1, .1], c: [.04, .07, .10], lift: .05 };
  const ear = (t, z = 0, lean = 0) => [t, .034, .905, .045 + z, .16, .20, .02, .14 + lean, .02, 0, .10, .05, 0], EAR = [1.28, .06, .09], earFeet = [{ x: .090, z: -.040, yaw: .35 }, { x: -.120, z: .020, yaw: -.15 }];

  const fist = { ...H.loose, c: [.95, 1.05, .60] };
  return {
    // Long, low, level steps. Only the eyes go to the sides.
    stalk: gait(K, C, { rounds: 2, G: { stride: 1.62, T: .92, track: .045, toeOut: .08, lift: .050, push: .90, strike: .34, heel: .23, yaw: .10, chest: .115, roll: .036, shift: .012, lean: .095, arm: .40, sling: .040 }, stand: { h: .968 }, S: { post: [.030, .020, .07] } },
      { arms: [[[0, fist]], [[0, fist]]], gaze: [[0, 0, .02], [.16, .12, .02], [.34, 0, .02], [.72, -.12, .02], [1, 0, .02]], eyes: [[0, 0, 0], [.09, .55, 0], [.22, .55, 0], [.31, 0, 0], [.56, 0, 0], [.65, -.55, 0], [.79, -.55, 0], [.88, 0, 0], [1, 0, 0]], blink: [.45], face: [[0, -.0008, -.04], [1, -.0008, -.04]] }, 30),
    // Loads on the back foot, the knee comes up, the sole goes through the door at the height of the wheel, and the leg comes down heavy.
    kickIn: act(K, C, 1.9, 36, {
      plan: (i, t) => (i === 1 && t > .50 ? asFoot(kick(t)) : load(i, t)), follow: 0,
      rows: [ready(0), [.22, .050, .895, -.045, .06, .02, .03, .05, -.05, 0, .05, -.05, 0], [.50, .076, .868, -.015, .10, -.06, .02, .08, -.05, 0, .08, -.05, 0], [.74, .082, .892, .005, -.08, .10, -.02, .15, 0, 0, .12, .03, 0], [.90, .080, .900, .075, -.34, .34, -.06, .20, -.08, .03, .16, -.12, .02], [1.00, .080, .896, .084, -.31, .32, -.06, .20, -.07, .03, .16, -.10, .02], [1.16, .064, .885, .060, -.06, .18, -.02, .14, -.02, 0, .12, -.03, 0], [1.40, .018, .848, .055, .12, .06, .02, .12, 0, 0, .10, .02, 0], [1.62, .026, .890, .025, .06, .12, .05, .05, 0, 0, .05, 0, 0], ready(1.9)],
      arms: [[[0, RD], [.34, GUARD], [.62, GUARD], [.90, FLING_L], [1.02, FLING_L], [1.55, RD, [.03, .02, .03]], [1.9, RD]], [[0, RD], [.36, GUARD], [.66, GUARD], [.90, FLING_R], [1.03, FLING_R], [1.60, RD, [.04, 0, .02]], [1.9, RD]]],
      gaze: [[0, 0, 0], [.40, 0, .05], [.90, 0, .12], [1.12, 0, .02], [1.40, 0, .07], [1.9, 0, 0]], face: [[0, 0, 0], [.80, -.0016, -.10], [1.10, -.0014, -.10], [1.9, 0, 0]], blink: [1.24],
    }, { hit: .90 / 1.9, starts: 'ready', ends: 'ready', foot: [-.06, .82, .93] }),
    // Left corner, right corner. The eyes are there first, the head follows, the shoulders only just begin to.
    corners: act(K, C, 2.1, 24, {
      cut: [[0, 0], [.42, .36], [.74, .58], [1.12, .92], [1.45, 1.14], [2.1, 1.7]],
      follow: .16, rows: [ready(0), [.34, s.x + .014, .884, .004, .05, .22, .05, .05, .03, 0, .04, .05, 0], [.74, s.x + .012, .886, .006, .05, .21, .05, .05, .03, 0, .04, .05, 0], [1.16, s.x - .018, .884, .010, .05, .02, .04, .05, -.03, 0, .04, -.05, 0], [1.50, s.x - .016, .888, .010, .045, .04, .045, .04, -.02, 0, .04, -.04, 0], ready(2.1)],
      arms: [[[0, RD], [.38, MID], [1.30, MID, [0, .02, 0]], [1.95, RD], [2.1, RD]], [[0, RD], [.10, RD], [.52, MID], [1.45, MID], [2.05, RD], [2.1, RD]]],
      gaze: [[0, 0, 0], [.10, .04, .01], [.42, .86, .03, .02], [.70, .90, .03, .02], [.80, .74, .02], [1.12, -.84, .03, -.02], [1.42, -.88, .03, -.02], [1.78, 0, .01], [2.1, 0, 0]], eyes: [[0, 0, 0], [.05, .10, 0], [.20, 1.15, .02], [.62, 1.05, .04], [.70, .90, .02], [.86, -1.15, .02], [1.34, -1.05, .04], [1.50, 0, 0], [2.1, 0, 0]], blink: [.75, 1.64],
    }, { starts: 'ready', ends: 'ready' }),

    // Left palm on the wall, right arm shut over the ribs; the right leg is brought along rather than used.
    wallWalk: gait(K, C, { G: { stride: .86, T: 1.36, track: .070, toeOut: .10, lift: .034, push: .36, strike: .15, heel: .30, yaw: .05, chest: .035, roll: .050, shift: .028, lean: .015, arm: 0, sling: 0 }, stand: { h: .950 }, S: { post: [.10, .10, .14], breath: 1.36 }, beats: [{ i: 0, at: 0, swing: .34 }, { i: 1, at: .56, swing: .46, lift: .008, dz: -.05, yaw: -.10 }] },
      { arms: [[[0, wallAt(1.15, .13)]], [[0, RIBS]]], live: [null, along], wind: 1.7, tor: [[0, .02, 0, -.06, .02, 0, -.05], [.30, 0, 0, -.05, .01, 0, -.04], [.74, .08, .03, -.11, .07, .03, -.06], [1, .02, 0, -.06, .02, 0, -.05]], gaze: [[0, 0, .20, -.04], [.36, .05, .15, -.04], [.76, -.03, .31, -.07], [1, 0, .20, -.04]], face: [[0, -.0012, .06, .02], [.70, -.0020, .10, .035], [1, -.0012, .06, .02]], blink: [.72] }, 28, { wall: [1, W], hand: [W, 1.23, .26] }),
    // Turns on three bad steps until the wall has her back, holds there for a breath, and the knees let go.
    slideDown: act(K, C, 4.2, 20, {
      cut: [[0, 0], [.34, .18], [1.80, 1.34], [2.18, 1.52], [3.26, 2.46], [4.2, 3.2]],
      from: [{ x: .074, z: .030, yaw: .10 }, { x: -.074, z: -.070, yaw: -.15 }], follow: 0, wind: 1.7, still: .6,
      steps: [{ i: 1, x: -.100, z: -.090, yaw: -1.0, t0: .34, t1: .80, lift: .020 }, { i: 0, x: -.030, z: .110, yaw: -1.35, t0: .86, t1: 1.30 }, { i: 1, x: -.140, z: -.100, yaw: -1.65, t0: 1.38, t1: 1.80, lift: .018 }, { i: 1, ...satFeet[1], t0: 2.30, t1: 3.05, lift: .010 }, { i: 0, ...satFeet[0], t0: 3.08, t1: 3.36, lift: .010 }],
      rows: [[0, .030, .885, 0, .02, -.02, -.02, .10, 0, -.08, .10, 0, -.05], [.55, .046, .872, .004, .06, -.42, .02, .13, -.04, -.04, .12, -.05, -.03], [1.12, .120, .866, .010, .04, -1.08, .02, .12, -.05, 0, .10, -.06, 0], [1.72, .252, .858, .010, -.15, -1.53, 0, .02, -.02, 0, .01, -.02, 0], [1.94, .262, .852, .010, -.16, -HALF, 0, .0, 0, 0, 0, 0, 0], [2.18, .264, .832, .010, -.15, -HALF, 0, .02, 0, 0, .01, 0, 0], [2.52, .276, .640, .010, -.12, -HALF, .02, .05, 0, 0, .03, 0, .01], [2.86, .296, .350, .010, -.09, -HALF, .02, .08, 0, .01, .04, 0, .02], [3.12, .312, .132, .010, -.05, -HALF, 0, .10, 0, .02, .05, 0, .02], [3.26, .316, .102, .010, -.04, -HALF, 0, .13, 0, .02, .07, 0, .02], [3.56, .319, .107, .010, -.08, -HALF, 0, .09, 0, .02, .02, 0, .02], down(4.2)],
      arms: [[[0, wallAt(1.15, .26)], [1.05, wallAt(1.15, .26)], [1.55, wallAt(1.15, .40), [-.03, .02, 0]], [2.10, wallAt(1.15, .40)], [3.12, wallAt(.58, .42)], [3.36, wallAt(.58, .42)], [4.02, KNEE, [-.02, .05, .02]], [4.2, KNEE]], [[0, RIBS]]],
      gaze: [[0, 0, .20, -.04], [.40, -.30, .28], [1.05, -1.18, .26], [1.70, -1.50, .06], [2.0, -HALF, -.12, .02], [2.50, -HALF, -.06, .02], [3.24, -1.52, .24, .02], [3.48, -1.53, .16, .03], [4.05, ...SAT], [4.2, ...SAT]], face: [[0, -.0012, .06, .02], [1.80, -.0022, .12, .04], [2.60, -.0012, .10, .02], [3.26, -.0026, .13, .05], [4.2, -.0010, .08, .02]], blink: [.62, ...shut(1.78, 2.14), ...shut(3.22, 3.52)],
    }, { starts: 'gait', ends: 'down', wall: [1, W], hand: [W, 1.23, .26], floor: 0 }),
    // Head against the wall, one knee up, one leg out. Only the ribs work.
    downSit: act(K, { ...C, S: { ...C.S, breath: 1.87 } }, 5.6, 12, {
      loop: true, from: satFeet, follow: 0, wind: 2.6, still: .6, rows: [down(0), [1.5, .320, .106, .011, -.10, -HALF, .005, .082, 0, .025, .012, 0, .02], [2.9, .319, .106, .010, -.09, -HALF, 0, .11, .02, .02, .040, .02, .01], [4.2, .320, .106, .010, -.10, -HALF, 0, .080, 0, .02, .008, 0, .02], down(5.6)],
      arms: [[[0, KNEE]], [[0, RIBS]]], live: [(ph) => { const w = bell(ph - .52, .09); return [.12 * w, .14 * w, 0, -.006 * w, 0, -.008 * w]; }, null],
      gaze: [[0, ...SAT], [1.6, -1.52, -.24, .07], [2.7, -1.50, -.02, .03], [3.3, -1.50, .02, .03], [4.6, -1.60, -.27, .07], [5.6, ...SAT]], face: [[0, -.0010, .08, .02], [2.8, -.0024, .13, .045], [4.2, -.0010, .07, .02], [5.6, -.0010, .08, .02]], blink: [1.2, ...shut(2.66, 3.30), 4.9],
    }, { starts: 'down', ends: 'down', wall: [1, W], floor: 0 }),
    // Feet in, chest over the knees, and up along the wall by the left hand. Then she turns off it and will not be helped.
    pushUp: act(K, C, 5.0, 18, {
      cut: [[0, 0], [.34, .15], [1.18, .82], [2.50, 1.78], [4.16, 3.08], [5.0, 3.7]],
      from: satFeet, follow: 0, wind: 1.6,
      steps: [{ i: 1, x: -.100, z: -.100, yaw: -1.65, t0: .34, t1: .84, lift: .014 }, { i: 0, x: -.020, z: .120, yaw: -1.40, t0: .86, t1: 1.18, lift: .020 }, { i: 0, x: .100, z: .060, yaw: -.55, t0: 2.86, t1: 3.24 }, { i: 1, ...home[1], t0: 3.32, t1: 3.74 }, { i: 0, ...home[0], t0: 3.82, t1: 4.16 }],
      rows: [down(0), [.48, .320, .106, .010, -.06, -HALF, 0, .13, 0, 0, .08, 0, 0], [1.10, .306, .108, .010, .08, -HALF, 0, .26, .02, 0, .17, .02, 0], [1.42, .288, .150, .010, .27, -1.56, 0, .23, .02, 0, .15, .02, 0], [2.02, .205, .500, .012, .31, -1.54, .02, .18, .03, 0, .12, .03, 0], [2.54, .095, .795, .016, .19, -1.46, .02, .13, .02, 0, .10, 0, 0], [2.94, -.050, .880, -.034, .10, -1.24, -.01, .12, .04, 0, .10, .05, 0], [3.28, .070, .885, .020, .07, -.72, -.02, .09, .05, 0, .08, .06, 0], [3.76, -.020, .902, .022, .05, -.08, .03, .05, .02, 0, .05, .02, 0], [4.24, .030, .914, .008, .03, .10, .05, .03, 0, 0, .03, 0, 0], [5.0]],
      arms: [[[0, KNEE], [.40, KNEE], [1.02, wallAt(.46, .36), [-.03, .05, .04]], [1.40, wallAt(.46, .36)], [2.50, wallAt(.98, .28)], [2.80, wallAt(1.03, .28)], [3.70, EASY, [0, -.03, .02]], [3.98, EASY], [4.80, 'home', [.04, .02, .08]], [5.0, 'home']], [[0, RIBS], [3.70, RIBS], [4.86, 'home', [.03, .02, .06]], [5.0, 'home']]],
      gaze: [[0, ...SAT], [.42, -1.54, .10, .02], [1.05, -1.54, .40], [1.70, -1.52, .22], [2.45, -1.46, .16], [2.80, -1.10, .12], [3.30, -.25, .10], [3.80, 0, .05], [4.30, 0, -.03], [5.0, 0, 0]], face: [[0, -.0010, .08, .02], [1.60, -.0026, -.06, .05], [2.50, -.0020, -.02, .03], [3.40, -.0008, .04, .01], [5.0, 0, 0, 0]], blink: [.40, ...shut(1.48, 1.76), 3.02, 4.30],
    }, { starts: 'down', wall: [1, W], hand: [W, 1.05, .32], floor: 0 }),

    // Straight arms, the weight behind them. He pulls one way, she corrects.
    drive: gait(K, C, { rounds: 2, reach: .22, G: { stride: 1.02, T: .84, track: .088, toeOut: .15, lift: .044, push: .95, strike: .20, heel: .22, yaw: .06, chest: .04, roll: .036, shift: .020, lean: .150, arm: 0, sling: 0 }, stand: { h: .945 }, S: { post: [.050, .030, .05] }, beats: [{ i: 0, at: 0 }, { i: 1, at: .50, dz: -.03 }, { i: 0, at: 1.03, dx: .025 }, { i: 1, at: 1.48, dz: .03, dx: -.015 }] },
      { arms: [[[0, grip(1.13, .47)]], [[0, collar(1.40, .52)]]], live: [(ph) => [.06 * bell(ph - .3, .1), .06 * bell(ph - .3, .1), 0, -jx(ph), .010 * Math.sin(TAU * 2 * ph), jz(ph)], (ph) => [0, 0, 0, jx(ph), .008 * Math.sin(TAU * 2 * ph + .6), jz(ph) * .7]], tor: [[0, 0, 0, 0, 0, 0, 0], [.22, .02, -.05, .02, .02, -.05, .01], [.52, -.02, .02, -.01, 0, .02, 0], [.76, .03, .06, -.03, .03, .06, -.02], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, .03, .02], [.26, -.10, .04, -.02], [.55, .05, 0], [.78, .12, .05, .02], [1, .03, .02]], face: [[0, -.0014, -.08], [.76, -.0022, -.12, .01], [1, -.0014, -.08]], blink: [.55] }, 30, { hand: [-.02, 1.44, .60] }),
    // Draws him in, turns the hips and puts him where he is going. One hand stays in the air until he is gone.
    sendOff: act(K, C, 2.2, 28, {
      from: [{ x: .090, z: .140, yaw: .15 }, { x: -.090, z: -.160, yaw: -.15 }], follow: .10, steps: [{ i: 1, x: -.095, z: .240, yaw: -.10, t0: .20, t1: .45 }, { i: 0, ...home[0], t0: .86, t1: 1.16 }, { i: 1, ...home[1], t0: 1.26, t1: 1.60 }],
      rows: [[0, .010, .880, .020, .13, 0, 0, .08, 0, 0, .06, 0, 0], [.26, .024, .858, -.065, .08, -.18, .02, .12, -.07, 0, .10, -.08, 0], [.50, .014, .866, .130, .25, .18, 0, .15, .05, 0, .12, .07, 0], [.70, .010, .870, .152, .21, .22, 0, .13, .06, 0, .10, .08, 0], [.98, -.045, .888, .095, .11, .18, .01, .08, .04, 0, .07, .04, 0], [1.42, .050, .900, .020, .05, .14, .05, .04, .02, 0, .03, .02, 0], ready(2.2)],
      arms: [[[0, grip(1.13, .47)], [.26, grip(1.10, .34)], [.50, away(.13, 1.22, .70)], [.62, away(.13, 1.22, .70)], [1.20, RD, [.05, .03, .04]], [2.2, RD]], [[0, collar(1.40, .52)], [.26, collar(1.35, .36)], [.50, away(.04, 1.34, .74)], [.86, away(.05, 1.33, .72)], [1.62, RD, [.05, .02, .06]], [2.2, RD]]],
      gaze: [[0, .03, .02], [.26, .06, .05], [.52, .12, .02], [1.0, .42, .02, .02], [1.55, .46, .01, .03], [1.95, .02, 0], [2.2, 0, 0]], eyes: [[0, 0, 0], [.30, .15, 0], [.75, .55, 0], [1.50, .60, 0], [1.72, 0, 0], [2.2, 0, 0]], face: [[0, -.0014, -.08], [.46, -.0026, -.14, .02], [1.10, -.0008, -.04], [2.2, 0, 0]], blink: [.60, 1.66],
    }, { hit: .50 / 2.2, starts: 'gait', ends: 'ready', hand: [-.02, 1.44, .60] }),
    // Palm over palm, twice, then both down the seams of the trousers. She is already looking at the room.
    wipeHands: act(K, C, 3.0, 24, {
      cut: [[0, 0], [.44, .38], [1.58, 1.18], [2.26, 1.72], [3.0, 2.3]],
      rows: [ready(0), [.60, s.x - .010, .912, .006, .03, .10, .05, .06, 0, 0, .06, 0, 0], [1.50, s.x - .016, .914, .006, .03, .09, .045, .06, -.02, 0, .05, -.02, 0], [2.05, s.x + .004, .908, .004, .05, .13, .06, .06, 0, 0, .05, 0, 0], [2.45, s.x, .920, .002, .01, .14, .06, 0, 0, 0, 0, 0, 0], [3.0]],
      arms: [[[0, RD], [.46, PALM, [.02, .02, .03]], [1.56, PALM], [1.92, HIP(.05), [.05, 0, .03]], [2.18, HIP(-.02)], [2.90, 'home', [.05, .02, .09]], [3.0, 'home']], [[0, RD], [.44, PALM, [.03, .01, .04]], [1.58, PALM], [1.98, HIP(.05), [.05, 0, .02]], [2.26, HIP(-.02)], [2.95, 'home', [.05, .02, .10]], [3.0, 'home']]],
      live: [(ph, t) => { const b = brush(t); return [0, 0, 0, .004 * Math.abs(b), -.048 * b, .026 * b]; }, (ph, t) => { const b = brush(t); return [0, 0, 0, .004 * Math.abs(b), .048 * b, -.026 * b]; }],
      gaze: [[0, 0, 0], [.42, .02, .40, .02], [1.10, .02, .38, .02], [1.42, .34, .03, .02], [1.90, .30, .02, .02], [2.30, 0, -.01], [3.0, 0, 0]], blink: [.36, 1.30, 2.12],
    }, { starts: 'ready' }),

    // Shoulder first, knees soft, each foot tried before it is trusted.
    prowl: gait(K, C, { yaw: .30, swing: .45, reach: .25, G: { stride: .88, T: 1.30, track: .040, toeOut: .06, lift: .070, push: .55, strike: .20, heel: .34, yaw: .06, chest: .04, roll: .030, shift: .016, lean: .030, arm: .06, sling: 0 }, stand: { h: .925 }, S: { post: [.090, .070, .10] } },
      { arms: [[[0, LOW]], [[0, RD]]], gaze: [[0, 0, .04], [.30, .10, .03, .01], [.62, .02, .05], [.82, -.08, .04, -.01], [1, 0, .04]], eyes: [[0, 0, .02], [.18, .32, 0], [.40, .30, 0], [.60, -.26, .02], [.82, -.24, 0], [1, 0, .02]], still: .3, blink: [.51] }, 28),
    // Ear to the steel, one palm flat on it. Nothing moves but the eyes.
    listen: act(K, C, 4.8, 12, {
      loop: true, from: earFeet, follow: 0, still: .25, wind: .5, rows: [ear(0), [2.3, .036, .904, .048, .162, .20, .02, .144, .02, 0, .104, .05, 0], ear(4.8)], arms: [[[0, LOW]], [[0, ON_DOOR]]],
      gaze: [[0, ...EAR], [2.0, 1.30, .08, .10], [3.4, 1.27, .05, .10], [4.8, ...EAR]], eyes: [[0, 1.30, .02], [.8, 1.75, .02], [1.9, 1.72, .10], [2.5, 1.05, .08], [3.7, 1.02, 0], [4.2, 1.30, .02], [4.8, 1.30, .02]], blink: [2.2],
    }, { starts: 'listen', ends: 'listen', door: DZ, hand: [-.27, 1.19, DZ] }),
    // Without leaving the door: the free hand goes up behind her, open, toward the room.
    hushRoom: act(K, C, 2.0, 22, {
      cut: [[0, 0], [.50, .42], [1.28, .95], [2.0, 1.6]],
      from: earFeet, follow: 0, still: .25, wind: .4, rows: [ear(0), [.44, .036, .900, .049, .162, .20, .015, .145, .03, 0, .105, .07, 0], [1.35, .036, .900, .049, .162, .20, .015, .145, .03, 0, .105, .06, 0], ear(2.0)],
      arms: [[[0, LOW], [.10, LOW], [.50, HUSH, [.05, 0, .03]], [1.28, HUSH], [1.92, LOW, [.04, 0, .03]], [2.0, LOW]], [[0, ON_DOOR]]], live: [null, (ph, t) => { const w = bell(t - .56, .10); return [0, .06 * w, 0, 0, -.008 * w, 0]; }],
      gaze: [[0, ...EAR], [.50, 1.44, .02, .06], [.92, 1.40, .03, .07], [1.60, ...EAR], [2.0, ...EAR]], eyes: [[0, 1.30, .02], [.22, 2.0, 0], [.90, 1.95, 0], [1.14, 1.30, .02], [2.0, 1.30, .02]], face: [[0, 0, 0], [.50, -.0012, -.05], [1.3, -.0010, -.04], [2.0, 0, 0]], blink: [1.10],
    }, { starts: 'listen', ends: 'listen', door: DZ, hand: [-.27, 1.19, DZ] }),
    // They have gone past. The air goes out of her, the shoulders come down, and she steps off the door.
    easeOff: act(K, C, 2.8, 18, {
      cut: [[0, 0], [.40, .20], [1.76, 1.36], [2.8, 2.15]],
      from: earFeet, steps: [{ i: 1, ...home[1], t0: 1.02, t1: 1.34, lift: .030 }, { i: 0, ...home[0], t0: 1.46, t1: 1.76, lift: .030 }], follow: 0, wind: 1.4,
      rows: [ear(0), [.42, .036, .908, .038, .13, .20, .02, .10, .02, 0, .04, .05, 0], [.86, .048, .892, .018, .09, .19, .03, .12, .02, 0, .11, .03, 0], [1.40, -.020, .902, .012, .05, .16, .05, .07, .01, 0, .06, .01, 0], [1.90, .040, .920, .006, .02, .14, .06, .02, 0, 0, .02, 0, 0], [2.8]],
      arms: [[[0, LOW], [.40, LOW], [1.05, EASY], [1.70, EASY], [2.70, 'home', [.05, .02, .10]], [2.8, 'home']], [[0, ON_DOOR], [.52, ON_DOOR], [1.20, EASY, [.02, .02, -.02]], [1.84, EASY], [2.76, 'home', [.05, .02, .11]], [2.8, 'home']]],
      gaze: [[0, ...EAR], [.40, 1.16, .02, .04], [.86, .82, .20, .02], [1.45, .22, .10], [1.95, 0, -.02], [2.8, 0, 0]], shrug: (t) => .05 * bell(t - .38, .20) - .05 * bell(t - .92, .28), blink: [...shut(.70, .98), 1.60],
    }, { starts: 'listen', door: DZ, hand: [-.27, 1.19, DZ] }),
  };
}

// ───────────────────────── the nerd ─────────────────────────
function nerd(C, K) {
  const D = C.D.fit, k = D.k, G = C.S.G, home = homeFeet(C), s = stance(C), sx = D.at.lUpperArm.x / k, U = D.coat(HALF, D.hipY + .36 * k)[2] / k, F = D.coat(HALF, D.hipY + .03)[2] / k, up = (h) => (D.at.head.y - D.at.lUpperArm.y) / k + h;
  const OPEN = { sp: 'h', p: [.14, -.30, .26], f: [0, .10, 1], n: [-.40, .90, 0], pole: [.9, -1, -.2], c: [.30, .36, .10] }, LAX = { sp: 'h', p: [.10, -.44, .13], f: [-.05, -1, .25], n: [-1, .05, -.4], pole: [.7, 0, -1], c: [.35, .45, .25] };

  // ── late run: an armful of paper held against the jumper
  const UNDER = { sp: 'c', p: [-sx + .030, -.33, U + .12], f: [-.95, .12, .10], n: [-.10, .50, -.85], pole: [.7, -1, -.2], c: [.28, .30, .10], hug: true }, OVER = { sp: 'c', p: [-sx + .055, -.17, U + .165], f: [-.85, -.35, .10], n: [0, -.20, -1], pole: [.9, -1, .1], c: [.25, .28, .15], lift: .04, hug: true };
  const jog = (ph) => [0, 0, 0, 0, .008 * Math.sin(TAU * 4 * ph - 1.1), .004 * Math.sin(TAU * 4 * ph)];
  const FLY_L = { sp: 'h', p: [.10, -.10, .44], f: [.10, .25, 1], n: [-.50, .80, 0], pole: [.9, -1, -.2], c: [.05, .10, 0], fwd: .10 }, FLY_R = { sp: 'h', p: [.17, -.17, .40], f: [.05, .05, 1], n: [-.60, .75, 0], pole: [.9, -1, -.2], c: [.12, .18, .05], fwd: .08 };
  // Down on the right knee, turned along the table so that he never has to be inside it.
  const kneeL = { x: .330, z: -.050, yaw: 1.45 }, kneeR = { x: -.316, z: -.064, yaw: 1.30 }, crouch = (t) => [t, .020, .470, -.050, .44, 1.30, 0, .30, 0, 0, .24, 0, 0], LOOK = [1.25, .90, 0];
  const CLUTCH = { sp: 'c', p: [-sx + .075, -.25, U + .10], f: [-.80, .55, 0], n: [-.10, 0, -1], pole: [.8, -1, .1], c: [.30, .36, .20], hug: true }, PUT = { sp: 'c', p: [-sx + .070, -.21, U + .16], f: [-.85, -.15, .05], n: [0, -.15, -1], pole: [.9, -1, .1], c: [.30, .34, .20], hug: true };
  const pick = (x, y, z) => ({ sp: 'w', scale: false, p: [-x, y, z], f: [-.35, -.93, 0], n: [.90, -.35, -.20], pole: [.2, .6, .8], c: [.35, .45, .30], lift: y < .2 ? -.15 : 0 }), HOVER = pick(.36, .30, .10); // right hand: its outward is -x
  const skidFeet = K.footfalls(D, G, [{ x: .048, z: -.200, yaw: 0 }, { x: -.048, z: .080, yaw: 0 }], [{ i: 1, x: -.070, z: .270, yaw: -.08, t0: .03, t1: .19 }, { i: 0, x: .090, z: -.020, yaw: .10, t0: .13, t1: .33 }, { i: 1, ...home[1], t0: 1.0, t1: 1.30 }, { i: 0, ...kneeL, t0: 1.82, t1: 2.18 }, { i: 1, ...kneeR, t0: 2.22, t1: 2.64, lift: .030 }]);
  const riseR = keyed([[1.24, ...rolled(D, kneeR, .90)], [1.48, -.190, .180, -.030, .50, .60, .20], [1.72, ...rolled(D, home[1])]]), riseL = K.footfalls(D, G, [kneeL, home[1]], [{ i: 0, ...home[0], t0: 1.82, t1: 2.18, lift: .040 }]);

  // ── delivered: held up by the upper arms, so the shoulders ride high and the hands have nothing to do
  const HELD_L = { sp: 'h', p: [.17, -.30, .20], f: [-.35, -.75, .50], n: [-.60, -.10, -.60], pole: [1, .25, -.6], c: [.40, .50, .30], lift: .17 }, HELD_R = { sp: 'h', p: [.15, -.34, .17], f: [-.25, -.90, .35], n: [-.70, -.05, -.50], pole: [1, .15, -.7], c: [.50, .60, .35], lift: .11 };
  const SAVE_L = { sp: 'h', p: [.30, -.14, .26], f: [.30, .05, .90], n: [-.10, -1, 0], pole: [.8, -1, -.3], c: [.08, .12, 0], lift: .08 }, SAVE_R = { sp: 'h', p: [.36, -.24, .08], f: [.55, -.10, .75], n: [0, -1, -.10], pole: [.6, -1, -.6], c: [.12, .18, 0], lift: .05 };
  const HEM = { sp: 'r', p: [.105, -.030, F + .012], f: [-.15, -1, .15], n: [-.10, 0, -1], pole: [.9, 0, -.7], c: [1.0, 1.1, .8], hug: true };

  // ── under: on his knees at the edge of the table with head and shoulders beneath it
  const kg = (i, z) => ({ x: i ? -.092 : .080, z, yaw: i ? -.06 : .03 }), kn = (i, z) => rolled(D, kg(i, z), 1.2), Z0 = -.595, Z1 = -.720, over = (a, b, lift) => a.map((v, i) => (v + b[i]) / 2 + (i === 1 ? lift : 0));
  const under = (t) => [t, 0, .388, -.310, 1.29, 0, 0, .15, 0, 0, .05, 0, 0], BUSY = [-.10, 1.17, 0], stepL = { x: .075, z: -.120, yaw: .02 };
  const FLOOR = { sp: 'w', scale: false, p: [.190, .035, .160], f: [.10, -.05, 1], n: [0, -1, 0], pole: [.8, 0, -.6], c: [.06, .08, .10] }, WORK = { sp: 'w', scale: false, p: [.100, .270, .500], f: [-.10, -.20, 1], n: [-.50, -.80, 0], pole: [.9, .3, -.3], c: [.75, .80, .60] };
  const FLOOR_R = { ...FLOOR, p: [.170, .035, .060] }, CROWN = { sp: 'c', p: [-sx + .085, up(.150), -.020], f: [-.75, .35, -.45], n: [-.60, -.75, .10], pole: [1, .25, .1], c: [.20, .26, .20], lift: .16, hug: true }, PUSH = { sp: 'w', scale: false, p: [.110, .600, .030], f: [-.20, -.35, 1], n: [0, -1, -.30], pole: [1, -.1, -.4], c: [.35, .42, .20] }, LAP = { sp: 'r', p: [.100, -.080, .150], f: [-.10, -.75, .60], n: [-.10, -.60, -.80], pole: [1, 0, -.6], c: [.25, .30, .20] };
  const upL = keyed([[0, ...kn(0, Z0)], [1.45, ...kn(0, Z0)], [1.63, ...over(kn(0, Z0), kn(0, Z1), .018)], [1.80, ...kn(0, Z1)], [2.70, ...kn(0, Z1)], [2.93, .080, .200, -.370, .35, .02, .10], [3.16, ...rolled(D, stepL)], [3.98, ...rolled(D, stepL)], [4.11, ...over(rolled(D, stepL), rolled(D, home[0]), .024)], [4.24, ...rolled(D, home[0])]]);
  const upR = keyed([[0, ...kn(1, Z0)], [1.12, ...kn(1, Z0)], [1.30, ...over(kn(1, Z0), kn(1, Z1), .018)], [1.48, ...kn(1, Z1)], [3.28, ...kn(1, Z1)], [3.54, -.080, .210, -.330, .60, 0, .30], [3.82, ...rolled(D, home[1])]]);

  // ── triple check
  const wheel = (y, c = 1.2) => ({ sp: 'w', scale: false, p: [.150, y, .360], f: [-.20, .25, 1], n: [-.30, -.90, .15], pole: [.8, -1, -.2], c: [c, c + .05, .80], fwd: .06 });

  return {
    // Too fast for his own feet, looking over the pile, then where he is going, then at the pile.
    runPapers: gait(K, C, { rounds: 2, shift: .03, swing: .56, reach: .18, hold: .8, G: { stride: 1.55, T: .60, track: .046, toeOut: .04, lift: .115, push: 1.0, strike: .15, heel: .15, yaw: .10, chest: .035, roll: .030, shift: .008, lean: .130, arm: 0, sling: 0, fling: .030 }, stand: { h: .950 } },
      { pel: [0, 1, 2, 3, 4, 5, 6, 7, 8].map((j) => [j / 8, 0, j % 2 ? -.15 : .10, 0, 0, 0, 0]), arms: [[[0, UNDER]], [[0, OVER]]], live: [jog, jog], gaze: [[0, 0, .08], [.30, .05, .36, .02], [.44, .05, .34, .02], [.66, -.04, .02], [1, 0, .08]], still: .4, blink: [.52], face: [[0, .0010, .05, .03], [1, .0010, .05, .03]] }, 32, { hand: [0, 1.12, .26] }),
    // The feet stop, he does not. Everything leaves his arms; he stands in it; then he is down among it.
    skid: act(K, C, 3.4, 26, {
      cut: [[0, 0], [.90, .88], [1.35, 1.25], [1.82, 1.50], [2.64, 2.16], [3.4, 2.75]],
      plan: (i, t) => { const f = skidFeet(i, t); return i === 1 && t > 2.64 ? asFoot(rolled(D, kneeR, .90 * ss(2.64, 2.98, t))) : f; }, follow: .05,
      rows: [[0, 0, .845, 0, .14, -.05, 0, .06, 0, 0, .04, 0, 0], [.16, 0, .802, -.075, -.13, -.05, 0, .05, 0, 0, .04, 0, 0], [.33, .004, .782, -.090, -.19, 0, .01, .10, 0, 0, .06, 0, 0], [.52, .010, .816, .030, .23, .06, .01, .17, .03, 0, .13, .03, 0], [.72, .008, .836, .054, .29, .04, 0, .14, .02, 0, .10, .02, 0], [1.12, .024, .862, .012, .09, -.02, .01, .03, 0, 0, .02, 0, 0], [1.62, -.010, .866, 0, .05, .04, 0, .05, 0, 0, .06, 0, 0], [2.02, -.035, .812, -.020, .14, .46, 0, .11, .05, 0, .10, .05, 0], [2.42, .130, .660, -.045, .28, 1.02, 0, .20, .03, 0, .17, .03, 0], [2.92, .035, .482, -.050, .46, 1.28, 0, .30, 0, 0, .25, 0, 0], crouch(3.4)],
      arms: [[[0, UNDER], [.36, UNDER], [.58, FLY_L], [.96, FLY_L], [1.56, OPEN, [.02, 0, .02]], [2.10, OPEN], [2.95, CLUTCH, [.05, -.08, .06]], [3.4, CLUTCH]], [[0, OVER], [.34, OVER], [.54, FLY_R], [1.04, FLY_R], [1.66, OPEN, [.03, 0, .02]], [2.02, OPEN], [2.96, HOVER, [.02, .05, .04]], [3.4, HOVER]]],
      gaze: [[0, 0, .10], [.30, 0, .24], [.52, 0, .42], [.80, .22, .44], [1.08, .46, .58, .03], [1.40, -.34, .52, -.03], [1.72, .10, .48], [2.10, .80, .78], [2.90, ...LOOK], [3.4, ...LOOK]], eyes: [[0, 0, .10], [.26, 0, .35], [.62, .35, .50], [.96, .60, .65], [1.18, -.50, .60], [1.60, .60, .60], [2.6, 1.30, .95], [3.4, ...LOOK]], face: [[0, .0010, .05, .03], [.50, .0030, .10, .07], [1.10, .0022, .12, .03], [1.80, .0006, .08, .01], [3.4, 0, 0, 0]], blink: [.48, 1.26, 2.20], shrug: (t) => .10 * bell(t - .56, .22) - .03 * bell(t - 1.66, .35),
    }, { hit: .50 / 3.4, starts: 'gait', ends: 'crouch', edge: EDGE, hand: [0, 1.12, .26] }),
    // One sheet, against the chest with it, the next one is further away.
    gather: act(K, C, 3.2, 18, {
      loop: true, plan: (i) => asFoot(i ? rolled(D, kneeR, .90) : rolled(D, kneeL)), follow: .05,
      rows: [crouch(0), [.46, .034, .466, -.042, .62, 1.27, .05, .34, -.06, .04, .30, -.08, .08], [.64, .034, .466, -.042, .62, 1.27, .05, .34, -.06, .04, .30, -.08, .08], [1.26, .014, .472, -.050, .38, 1.32, 0, .27, .02, 0, .20, .02, 0], [1.88, .026, .467, -.040, .60, 1.16, .06, .33, -.10, .05, .30, -.10, .09], [2.06, .026, .467, -.040, .60, 1.16, .06, .33, -.10, .05, .30, -.10, .09], [2.66, .018, .471, -.050, .40, 1.30, 0, .28, .02, 0, .21, .02, 0], crouch(3.2)],
      arms: [[[0, CLUTCH]], [[0, HOVER], [.46, pick(.47, .165, .12)], [.62, pick(.45, .170, .12)], [1.16, PUT, [.03, .02, .05]], [1.34, PUT], [1.88, pick(.36, .165, .20), [.03, .03, .04]], [2.04, pick(.34, .170, .19)], [2.60, PUT, [.03, .02, .05]], [2.74, PUT], [3.2, HOVER]]],
      live: [(ph, t) => { const p = bell(t - .54, .09) + bell(t - 1.96, .09); return [.45 * p, .40 * p, .35 * p, 0, 0, 0]; }, (ph, t) => { const p = bell(t - 1.25, .14) + bell(t - 2.67, .14); return [-.12 * p, -.14 * p, 0, .008 * p, .014 * p, 0]; }],
      gaze: [[0, ...LOOK], [.36, 1.18, .98], [.80, 1.20, .92], [1.14, 1.42, .74], [1.40, 1.10, .84], [1.78, .92, .98], [2.20, .98, .92], [2.60, 1.44, .72], [3.2, ...LOOK]], eyes: [[0, 1.25, .90], [.24, 1.12, 1.10], [.76, 1.60, .70], [1.10, 1.55, .66], [1.30, .80, .95], [1.90, .84, 1.05], [2.20, 1.55, .70], [2.80, 1.30, .85], [3.2, 1.25, .90]], blink: [.80, 2.16],
    }, { starts: 'crouch', ends: 'crouch', hand: [.47, .02, .12], floor: 0, edge: EDGE }),
    // Looks at how much there is, lets go of what he has, and gets up.
    giveUp: act(K, C, 2.9, 20, {
      cut: [[0, 0], [.50, .30], [1.24, .86], [2.18, 1.70], [2.9, 2.25]],
      plan: (i, t) => (i ? asFoot(riseR(t)) : riseL(0, t)), follow: .05, wind: 1.3,
      rows: [crouch(0), [.42, .018, .472, -.050, .34, 1.30, 0, .22, .02, 0, .16, .04, 0], [.86, .022, .468, -.050, .42, 1.26, 0, .31, 0, 0, .28, 0, 0], [1.22, .140, .520, -.048, .46, 1.14, 0, .25, 0, 0, .20, 0, 0], [1.50, .215, .665, -.040, .38, .86, 0, .18, 0, 0, .15, 0, 0], [1.76, .070, .790, -.022, .23, .46, .01, .12, .02, 0, .10, .02, 0], [2.02, -.034, .846, -.008, .10, .12, .02, .07, 0, 0, .06, 0, 0], [2.36, .002, .870, -.004, .02, -.03, .01, .01, 0, 0, .01, 0, 0], [2.9]],
      arms: [[[0, CLUTCH], [.56, CLUTCH], [.98, { sp: 'w', scale: false, p: [.36, .46, -.12], f: [.35, -.90, .10], n: [-.60, -.30, .50], pole: [.1, .3, -1], c: [.10, .14, 0] }], [1.60, LAX], [1.96, LAX], [2.72, 'home', [.05, .02, .06]], [2.9, 'home']], [[0, HOVER], [.50, HOVER], [1.10, { sp: 'r', p: [.090, .060, .260], f: [-.10, -.50, .85], n: [0, -.85, -.50], pole: [1, 0, -.6], c: [.25, .30, .20] }], [1.44, LAX], [2.04, LAX], [2.82, 'home', [.05, .02, .07]], [2.9, 'home']]],
      gaze: [[0, ...LOOK], [.36, 1.02, .52], [.70, .62, .62], [.96, 1.20, .88], [1.24, 1.05, .70], [1.80, .30, .30], [2.20, 0, .05], [2.48, 0, -.03], [2.9, 0, 0]], shrug: (t) => .06 * bell(t - .50, .20) - .07 * bell(t - .92, .26), face: [[0, 0, 0], [.55, .0016, .08, .02], [1.0, -.0004, .06], [2.2, .0008, .04], [2.9, 0, 0]], blink: [.62, ...shut(1.00, 1.22), 2.06],
    }, { hit: .82 / 2.9, starts: 'crouch', edge: EDGE }),

    // Four landings, none where he meant them. The toes trail.
    marched: gait(K, C, { rounds: 2, reach: .16, G: { stride: .80, T: .62, track: .044, toeOut: .02, lift: .036, push: 1.12, strike: .03, heel: .20, yaw: .05, chest: .02, roll: .022, shift: .004, lean: -.020, arm: 0, sling: 0 }, stand: { h: .955 }, S: { post: [-.030, .060, .22], shrug: .11 }, beats: [{ i: 0, at: 0, swing: .38 }, { i: 1, at: .46, swing: .34, dz: -.06 }, { i: 0, at: 1.04, swing: .46, dz: .03, dx: -.02 }, { i: 1, at: 1.42, swing: .30, dz: -.08, yaw: .12 }] },
      { arms: [[[0, HELD_L]], [[0, HELD_R]]], live: [(ph) => [0, .05 * Math.sin(TAU * 2 * ph), 0, 0, .010 * Math.sin(TAU * 2 * ph + 2), .012 * Math.sin(TAU * 2 * ph + 1)], (ph) => [0, .05 * Math.sin(TAU * 2 * ph + 1), 0, 0, .012 * Math.sin(TAU * 2 * ph + .6), .014 * Math.sin(TAU * 2 * ph)]], tor: [[0, 0, 0, 0, 0, 0, 0], [.27, .02, -.04, .03, .02, -.02, .02], [.62, -.02, .04, -.03, .01, .03, -.02], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, .10], [.24, .34, -.02, .03], [.44, .30, 0, .03], [.62, -.10, .28], [.82, -.34, .02, -.03], [1, 0, .10]], blink: [.54], face: [[0, .0016, .08, .02], [1, .0016, .08, .02]] }, 30, { hold: [.25, 1.20, -.01] }),
    // The hands on his arms are gone before he has his own weight back.
    letGo: act(K, C, 2.4, 24, {
      cut: [[0, 0], [.80, .78], [1.66, 1.44], [2.4, 2.0]],
      from: [{ x: .046, z: .060, yaw: .02 }, { x: -.046, z: -.140, yaw: -.02 }], follow: .08, steps: [{ i: 1, x: -.080, z: .260, yaw: -.06, t0: .11, t1: .38, lift: .040 }, { i: 0, x: .085, z: .200, yaw: .08, t0: .42, t1: .68, lift: .050 }, { i: 1, ...home[1], t0: .98, t1: 1.28 }, { i: 0, ...home[0], t0: 1.36, t1: 1.66 }],
      rows: [[0, 0, .850, 0, -.03, 0, 0, -.06, 0, 0, -.03, 0, 0], [.17, 0, .806, .045, .12, 0, .01, .08, 0, 0, .06, 0, 0], [.42, -.022, .796, .140, .26, .06, .02, .16, .03, .02, .13, .04, .01], [.70, .022, .820, .182, .20, .02, -.01, .13, 0, -.02, .11, 0, -.01], [1.10, .050, .850, .110, .09, -.05, -.01, .06, 0, 0, .06, 0, 0], [1.50, -.050, .862, .025, .04, -.06, .02, .03, 0, 0, .04, 0, 0], [1.86, .010, .872, 0, .01, -.05, .01, .01, 0, 0, .01, 0, 0], [2.4]],
      arms: [[[0, HELD_L], [.10, HELD_L], [.44, SAVE_L], [.76, SAVE_L], [1.40, LAX, [.04, .03, .02]], [1.58, LAX], [2.30, 'home', [.05, .02, .06]], [2.4, 'home']], [[0, HELD_R], [.14, HELD_R], [.50, SAVE_R], [.70, SAVE_R], [1.30, LAX, [.05, .02, .02]], [1.50, LAX], [2.20, 'home', [.05, .02, .07]], [2.4, 'home']]],
      gaze: [[0, 0, .10], [.20, 0, .30], [.46, 0, .50], [.76, .02, .34], [1.16, .74, .02, .04], [1.46, .78, .03, .04], [1.86, -.06, .04], [2.4, 0, 0]], eyes: [[0, 0, .10], [.20, 0, .55], [.70, 0, .40], [.92, 1.0, 0], [1.46, .95, 0], [1.62, 0, 0], [2.4, 0, 0]], face: [[0, .0016, .08, .02], [.40, .0028, .10, .05], [1.2, .0006, .06], [2.4, 0, 0]], blink: [.32, .90, 1.70],
    }, { hit: .08 / 2.4, starts: 'gait' }),
    // Hem of the jumper, pulled down once and then once more, and the glasses back where they belong.
    straighten: act(K, C, 3.3, 20, {
      cut: [[0, 0], [.60, .45], [1.52, 1.18], [2.40, 1.92], [3.3, 2.6]],
      follow: .10, rows: [[0], [.55, .008, .872, .002, .05, -.04, .012, .07, 0, 0, .06, 0, 0], [.92, .008, .866, .004, .03, -.04, .012, .04, 0, 0, .02, 0, 0], [1.12, .004, .870, .002, .05, -.05, .010, .06, 0, 0, .05, 0, 0], [1.40, -.004, .864, .004, .02, -.05, .006, .03, 0, 0, .01, 0, 0], [2.10, -.018, .874, -.002, .01, -.07, -.012, .01, 0, 0, .02, 0, 0], [2.70, -.010, .876, -.004, 0, -.05, -.002, -.01, 0, 0, -.01, 0, 0], [3.3]],
      arms: [[[0, 'home'], [.06, 'home'], [.54, HEM, [.05, 0, .06]], [1.62, HEM], [2.50, 'home', [.05, .02, .07]], [3.3, 'home']], [[0, 'home'], [.12, 'home'], [.60, HEM, [.06, 0, .05]], [1.52, HEM], [1.98, 'gNear', [.04, .02, .06]], [2.12, 'gPush'], [2.40, 'gPush'], [2.52, 'gNear'], [3.14, 'home', [.04, .02, .05]], [3.3, 'home']]],
      live: [(ph, t) => { const a = bell(t - .90, .13) + .75 * bell(t - 1.38, .12); return [.12 * a, .12 * a, 0, 0, -.026 * a, 0]; }, (ph, t) => { const a = bell(t - .93, .13) + .75 * bell(t - 1.36, .12); return [.12 * a, .12 * a, 0, .004 * a, -.024 * a, 0]; }],
      gaze: [[0, 0, 0], [.46, .03, .46, .02], [1.10, -.03, .42, -.01], [1.46, -.20, .06], [1.80, -.22, .04], [2.12, 0, .06], [2.30, 0, -.03], [2.70, .05, .02], [3.3, 0, 0]], shrug: (t) => .04 * bell(t - 1.10, .16), blink: [.40, 1.30, 2.24, 2.84], glasses: (t) => ({ slip: ss(.30, 1.10, t) * ss(2.36, 2.14, t) }), // they slid while he pulled; one finger under the bridge takes them up again
    }),

    // Head and shoulders in the dark under the table, one hand holding him up, the other at the cable.
    underTable: act(K, C, 4.4, 14, {
      loop: true, still: .5, follow: 0, plan: (i) => asFoot(kn(i, Z0)), rows: [under(0), [1.3, .010, .390, -.304, 1.28, .03, .01, .15, -.02, .01, .05, -.03, .01], [2.5, -.006, .387, -.312, 1.30, -.02, -.005, .14, .01, 0, .05, .01, 0], [3.4, .004, .389, -.306, 1.285, .01, 0, .15, 0, .01, .055, 0, .01], under(4.4)],
      arms: [[[0, FLOOR]], [[0, WORK]]], live: [(ph) => { const w = Math.sin(PI * ph) ** 2, a = TAU * ph * 6; return [.16 * w * Math.sin(a), .10 * w * Math.sin(a - .6), .22 * w * Math.cos(a), .008 * w * Math.cos(a), .007 * w * Math.sin(a), .030 * bell(ph - .52, .07)]; }, null],
      gaze: [[0, ...BUSY], [1.2, -.17, 1.23, .03], [2.3, -.04, 1.15, -.02], [3.3, -.13, 1.21, .02], [4.4, ...BUSY]], blink: [1.7, 3.6],
    }, { starts: 'under', ends: 'under', edge: EDGE, hand: [-.10, .24, .62], floor: 0 }),
    // The table's underside is at .708: working, the hair stays about 2 cm below it, at the knock it just touches; then he backs out from under the edge (z .24) before the head comes up.
    // Hears them. Up, and the edge of the table is there first. It hurts; it takes him a while to be polite again.
    comeUp: act(K, C, 4.7, 24, {
      cut: [[0, 0], [1.0, 1.0], [1.90, 1.52], [2.30, 1.84], [2.90, 2.15], [4.24, 3.25], [4.7, 3.6]],
      plan: (i, t) => asFoot(i ? upR(t) : upL(t)), follow: .05, still: .5,
      rows: [under(0), [.40, 0, .388, -.312, 1.29, 0, 0, .15, 0, 0, .06, 0, 0], [.80, 0, .394, -.306, 1.27, 0, 0, .16, 0, 0, .05, 0, 0], [.97, .004, .398, -.325, 1.29, 0, .01, .18, 0, .02, .12, 0, .02], [1.36, .004, .398, -.385, 1.20, 0, .01, .20, 0, .02, .14, 0, .02], [1.62, .002, .404, -.470, 1.06, 0, .01, .18, 0, .02, .16, 0, .02], [1.86, 0, .414, -.460, .76, 0, .01, .18, 0, .02, .16, 0, .02], [2.30, .002, .468, -.338, .22, -.03, .01, .15, 0, .02, .14, 0, .03], [2.74, -.010, .470, -.328, .18, -.04, .01, .13, 0, .02, .12, 0, .03], [3.18, .020, .505, -.262, .36, -.03, .01, .20, 0, .01, .14, 0, .02], [3.50, .046, .670, -.155, .33, -.02, 0, .17, 0, 0, .12, 0, .01], [3.84, .030, .800, -.070, .17, -.04, 0, .11, 0, 0, .09, 0, .01], [4.14, -.040, .858, -.018, .06, -.05, .02, .05, 0, 0, .04, 0, 0], [4.7]],
      arms: [[[0, FLOOR], [1.54, FLOOR], [2.18, LAP, [.03, .03, .02]], [2.80, LAP], [3.18, PUSH, [.02, .05, .02]], [3.52, PUSH], [3.98, LAX], [4.60, 'home', [.05, .02, .06]], [4.7, 'home']], [[0, WORK], [.24, WORK], [.50, FLOOR_R, [0, .06, 0]], [1.36, FLOOR_R], [2.02, CROWN, [.14, .04, .10]], [3.46, CROWN], [4.56, 'home', [.08, 0, .10]], [4.7, 'home']]],
      live: [(ph, t) => { const w = ss(2.05, 2.30, t) * ss(3.36, 3.05, t), a = TAU * (t - 2.05) * 1.6; return [.10 * w * Math.sin(a), .12 * w * Math.sin(a), 0, .012 * w * Math.sin(a), 0, .014 * w * Math.cos(a)]; }, null],
      gaze: [[0, ...BUSY], [.24, -.06, 1.15], [.56, 0, 1.11], [.80, 0, 1.12], [.98, .06, 1.30, .03], [1.40, .04, 1.20, .03], [1.88, 0, .80, .04], [2.34, .04, .46, .10], [2.90, .02, .34, .08], [3.50, 0, .20, .03], [4.05, 0, .02], [4.7, 0, 0]], eyes: [[0, -.10, 1.05], [.16, 0, .40], [.56, 0, .40], [.84, 0, .95], [1.60, 0, 1.0], [2.40, .04, .50], [2.80, 0, .05], [3.30, 0, .10], [4.7, 0, 0]],
      face: [[0, 0, 0], [.30, .0020, .04], [.80, .0020, .04, .01], [.96, -.0026, .10, .05], [1.80, -.0018, .12, .02], [2.80, -.0004, .08], [4.7, 0, 0]], shrug: (t) => .16 * bell(t - .98, .22), blink: [...shut(.84, 1.62), ...shut(2.10, 2.34), 3.30, 4.10],
    }, { hit: .80 / 4.7, starts: 'under', edge: EDGE, knock: [0, .71, EDGE], hand: [-.10, .24, .62] }),

    // Small quick steps with the head drawn in, both hands on the straps.
    scurry: gait(K, C, { rounds: 2, reach: .24, G: { stride: .98, T: .66, track: .044, toeOut: 0, lift: .052, push: .85, strike: .22, heel: .19, yaw: .06, chest: .04, roll: .026, shift: .008, lean: .085, arm: .10, sling: 0 }, stand: { h: .962 }, S: { shrug: .11, post: [.070, .120, .26] } },
      { arms: [[[0, 'straps']], [[0, 'straps']]], gaze: [[0, 0, .12], [.20, 0, .10], [.40, .52, .04, .03], [.56, .50, .05, .03], [.76, -.10, .12], [1, 0, .12]], eyes: [[0, 0, .10], [.22, .20, .05], [.34, .85, 0], [.54, .80, 0], [.64, -.20, .10], [.84, 0, .10], [1, 0, .10]], blink: [.62], face: [[0, .0010, .05], [1, .0010, .05]] }, 28),
    // The same nerves, backwards: he comes into the room looking at where he has been.
    scurryBack: gait(K, C, { back: true, reach: .24, G: { stride: .62, T: .78, track: .058, toeOut: .04, lift: .042, push: .30, strike: 0, heel: .20, yaw: .04, chest: .03, roll: .030, shift: .012, lean: .015, arm: 0, sling: 0 }, stand: { h: .955 }, S: { shrug: .10, post: [.090, .130, .28] } },
      { arms: [[[0, 'straps']], [[0, 'straps']]], gaze: [[0, .04, .02], [.45, -.06, .03, -.02], [1, .04, .02]], eyes: [[0, .10, 0], [.30, .12, 0], [.52, -.16, 0], [.82, -.14, 0], [1, .10, 0]], blink: [.40], face: [[0, .0014, .05], [1, .0014, .05]] }, 28),
    // Past one side of the frame, past the other. The feet want to be elsewhere, the neck does not.
    backPeek: act(K, C, 3.7, 14, {
      loop: true, follow: .12, rows: [[0], [.55, .022, .868, .012, .07, -.08, -.02, .05, 0, -.05, .04, 0, -.05], [1.15, .032, .864, .024, .10, -.10, -.03, .07, 0, -.07, .05, 0, -.06], [1.95, -.024, .866, .022, .09, .06, .04, .06, 0, .06, .05, 0, .06], [2.60, -.032, .864, .026, .10, .07, .045, .07, 0, .07, .05, 0, .07], [3.7]],
      arms: [[[0, 'home']], [[0, 'home']]], live: [null, (ph) => { const w = bell(ph - .42, .07) + bell(ph - .78, .05); return [.18 * w, .16 * w, 0, 0, 0, 0]; }],
      gaze: [[0, 0, 0], [.55, -.20, .02, -.05], [1.10, -.26, .01, -.08], [1.45, -.10, .03, -.02], [1.95, .22, .01, .06], [2.65, .28, .02, .08], [3.10, .06, .05, .02], [3.7, 0, 0]], eyes: [[0, 0, 0], [.36, -.45, 0], [1.05, -.42, 0], [1.30, .30, 0], [1.70, .50, 0], [2.50, .46, 0], [2.85, 0, .05], [3.7, 0, 0]], shrug: (t) => .05 * Math.sin(PI * t / 3.7) ** 2, blink: [1.34, 2.80],
    }),
    // Both hands on the wheel: a pull, a better pull, and then he only holds it.
    tryDoor: act(K, C, 2.9, 22, {
      cut: [[0, 0], [1.68, 1.60], [2.14, 1.80], [2.9, 2.3]],
      follow: .10, rows: [[0], [.34, .006, .870, .028, .05, -.05, .012, .04, 0, 0, .03, 0, 0], [.62, .006, .864, .044, .07, -.05, .012, .05, 0, 0, .04, 0, 0], [.86, .010, .846, -.070, -.07, -.03, .010, .05, .02, 0, .02, .03, 0], [1.10, .004, .862, .016, .04, -.05, .010, .05, 0, 0, .04, 0, 0], [1.36, -.004, .838, -.088, -.09, -.07, .006, .05, -.02, 0, .02, -.03, 0], [1.64, 0, .862, .010, .03, -.05, .010, .05, 0, 0, .05, 0, 0], [2.10, .002, .870, .012, .03, -.05, .012, .04, 0, 0, .04, 0, 0], [2.9]],
      arms: [[[0, 'home'], [.05, 'home'], [.56, wheel(1.17), [.04, 0, .03]], [1.76, wheel(1.17)], [2.02, wheel(1.17, .55)], [2.14, wheel(1.17, .55)], [2.80, 'home', [.05, .02, .02]], [2.9, 'home']], [[0, 'home'], [.60, wheel(1.06), [.05, 0, .03]], [1.68, wheel(1.06)], [2.40, 'home', [.05, .02, .03]], [2.9, 'home']]],
      gaze: [[0, 0, 0], [.36, 0, .36], [.90, .02, .28], [1.40, -.03, .30], [1.70, 0, .32], [2.00, .30, .06, .07], [2.36, .32, .05, .08], [2.66, 0, .10], [2.9, 0, 0]], eyes: [[0, 0, 0], [.24, 0, .50], [1.70, 0, .45], [1.90, .60, 0], [2.36, .60, 0], [2.52, 0, .20], [2.9, 0, 0]], face: [[0, 0, 0], [.86, -.0012, .02], [1.36, -.0020, .04, .01], [2.10, .0010, .06], [2.9, 0, 0]], blink: [.50, 1.72, 2.50],
    }, { hit: .86 / 2.9, hand: [0, 1.13, .42], door: .42 }),
  };
}

// ───────────────────────── the old man ─────────────────────────
function elder(C, K) {
  const D = C.D.fit, k = D.k, H = C.poses, s = stance(C), sx = D.at.lUpperArm.x / k, hs = C.D.headS * k, up = (h) => (D.at.head.y - D.at.lUpperArm.y) / k + h, TIP = C.S.tip, TIP_SEAT = C.S.tipSeat;
  // ── arm: the helper walks on his right. The cane hangs from that hand, unused, a hand's breadth off the floor.
  const CARRY = { ...H.caneHome, p: [.170, .985, .190], f: [-.10, -.36, .92], pole: [1, -.1, -.5], lift: .05 }, HUNG = [-.165, .060, .255];
  const PAT = { sp: 'w', scale: false, p: [-.100, 1.150, .130], f: [-.97, -.12, -.10], n: [-.08, -1, .05], pole: [.7, -.8, .2], c: [.12, .16, .10], fwd: .10 };
  const pats = (t) => .052 * ss(.86, 1.12, t) * ss(2.02, 1.80, t) * (1 - Math.min(1, bell(t - 1.28, .10) + bell(t - 1.66, .10)));
  // ── asleep: both hands on the cane between his knees
  const HELD = { ...H.caneHome, p: [.018, .912, .095] }, ONTOP = { ...H.caneOver, p: [.044, .935, .088] }, NAP_TIP = [0, 0, .160], NAP = [.06, .74, .10], nap = (t, q = 0) => [t, .10 + q, 0, .02, .10 + q, 0, .03], EYE2 = 2.16;
  // ── grief
  const bow = (t, q = 0) => [t, .012, .848 - q * .1, 0, .06, 0, .015, .10 + q, 0, .02, .11 + q, 0, .02], BOW = [.02, .42, .05];
  const EYES = { sp: 'c', p: [-sx + .112, up(.046), .188], f: [-.76, .60, -.20], n: [-.12, -.12, -1], pole: [.75, -1, .05], c: [.14, .18, .30], lift: .08, fwd: .05, hug: true }, JAW = { ...EYES, p: [-sx + .095, up(-.060), .174], f: [-.62, .72, -.25], c: [.22, .30, .35], lift: .05 };

  const awake = K.beat([[0, 0], [.80, .45], [1.26, .85], [2.16, 1.45], [3.40, 2.45], [4.90, 3.60], [5.4, 4.0]]);
  const wake = act(K, C, 5.4, 20, {
    cut: [[0, 0], [.80, .45], [1.26, .85], [2.16, 1.45], [3.40, 2.45], [4.90, 3.60], [5.4, 4.0]],
    sat: 1, follow: .08, tor: [nap(0), nap(2.10), nap(2.60, .015), [3.05, .09, 0, .01, .075, 0, .02], [3.80, .015, 0, 0, 0, 0, 0], [4.35, -.015, 0, 0, -.02, 0, 0], [5.4, 0, 0, 0, 0, 0, 0]],
    arms: [[[0, ONTOP], [3.30, ONTOP], [4.30, 'home', [.04, .04, .03]], [5.4, 'home']], [[0, HELD], [3.90, HELD], [4.90, 'home', [.03, .05, .03]], [5.4, 'home']]], tip: [[0, ...NAP_TIP], [3.95, ...NAP_TIP], [4.42, -.150, .070, .070], [4.86, ...TIP_SEAT], [5.4, ...TIP_SEAT]],
    live: [(ph, t) => { const w = bell(t - 2.50, .22); return [.22 * w, .24 * w, 0, 0, 0, 0]; }, (ph, t) => { const w = bell(t - 2.40, .24); return [.16 * w, .18 * w, .10 * w, 0, 0, 0]; }],
    gaze: [[0, ...NAP], [2.05, .06, .73, .10], [2.56, .05, .62, .08], [3.40, 0, .12, .02], [3.86, 0, -.04], [4.50, 0, .02], [5.4, 0, 0]], eyes: [[0, .06, .74], [.80, .06, .74], [1.16, .02, 0], [1.60, -.20, 0], [2.10, 0, 0], [5.4, 0, 0]],
    face: [[0, .0002, .03], [.80, .0002, .03], [1.20, .0004, -.02], [2.60, .0010, -.02], [3.60, -.0006, -.04], [5.4, 0, 0]], blink: [...shut(0, EYE2), 3.02, 4.62],
  }, { seated: true, starts: 'asleep', ends: 'seated' });
  const both = wake.pose; // the lids are one bone; tipping it opens the left eye alone. It gives way exactly as the engine opens both.
  wake.pose = (ph, P) => {
    both(ph, P); const t = awake.back(ph * awake.is), u = ss(.92, 1.26, t) * (t < EYE2 ? 1 : ss(.105, .035, t - EYE2)); if (u <= 0) return;
    P.move('lids', 0, .0028 * hs * u, -.00625 * hs * u); P.rot('lids', 0, .198 * u, .0889 * u); P.move('lBrow', 0, .0014 * hs * u, 0);
  };

  return {
    // To the men on one side, to the men on the other: a look, and the smallest drop of the chin.
    acknowledge: act(K, C, 4.6, 15, {
      cut: [[0, 0], [1.02, .75], [1.28, .88], [1.86, 1.36], [2.62, 1.92], [2.86, 2.04], [3.42, 2.52], [4.6, 3.4]],
      still: .7, follow: .12, rows: [[0], [.90, .006, .8795, -.009, 0, .03, .004, .01, 0, 0, .01, 0, 0], [1.60, .008, .8790, -.008, .005, .03, .002, .015, 0, 0, .02, 0, 0], [2.90, -.008, .8790, -.008, .005, -.03, .014, .015, 0, 0, .02, 0, 0], [3.50, -.006, .8795, -.009, 0, -.02, .012, 0, 0, 0, .005, 0, 0], [4.6]],
      arms: [[[0, 'home']], [[0, 'home']]], live: [(ph, t) => { const w = bell(t - 1.52, .16) + bell(t - 3.10, .16); return [.10 * w, .12 * w, 0, 0, 0, 0]; }, null],
      gaze: [[0, 0, 0], [.22, .03, 0], [1.02, .44, -.03, .02], [1.28, .45, -.03, .02], [1.52, .45, .09, .03], [1.86, .44, -.01, .02], [2.62, -.40, -.03, -.02], [2.86, -.41, -.03, -.02], [3.10, -.41, .08, -.03], [3.42, -.40, -.01, -.02], [4.12, 0, 0], [4.6, 0, 0]], eyes: [[0, 0, 0], [.34, .60, 0], [1.80, .55, 0], [2.10, -.55, 0], [3.36, -.50, 0], [3.64, 0, 0], [4.6, 0, 0]], blink: [1.96, 3.54],
    }),
    // Half of him is carried by the arm on his right. Short steps, the left foot always a little late.
    onArm: gait(K, C, { G: { stride: .72, T: 1.46, track: .070, toeOut: .15, lift: .024, push: .34, strike: .10, heel: .34, yaw: .035, chest: .025, roll: .030, shift: .020, lean: .025, arm: .12, sling: 0, sway: .018 }, stand: { h: .955 }, S: { post: [.150, .190, .28] }, beats: [{ i: 0, at: 0, swing: .42, dz: -.03 }, { i: 1, at: .47, swing: .36 }] },
      { arms: [[[0, 'hang']], [[0, CARRY]]], tip: [[0, ...HUNG], [.45, -.170, .052, .285], [1, ...HUNG]], tor: [[0, 0, 0, .05, 0, 0, .04], [.55, .02, -.02, .07, .02, -.02, .05], [1, 0, 0, .05, 0, 0, .04]], gaze: [[0, 0, .16, .02], [.50, -.05, .20, .03], [1, 0, .16, .02]], blink: [.62] }, 24, { side: -1, hand: [-.25, 1.10, .08] }),
    // Two light taps: that will do. The cane goes down, he goes onto it, and the arm is not needed any more.
    patHand: act(K, C, 3.8, 20, {
      cut: [[0, 0], [.28, .12], [1.08, .85], [1.84, 1.55], [2.62, 2.15], [3.8, 3.0]],
      follow: .14, rows: [[0, -.020, .866, -.004, .01, -.04, .028, .02, 0, .04, .02, 0, .03], [.90, -.022, .866, -.004, .015, -.08, .028, .03, -.05, .04, .04, -.07, .03], [1.80, -.020, .867, -.004, .015, -.08, .026, .03, -.05, .04, .04, -.07, .02], [2.42, -.004, .872, .002, .01, -.02, .014, .02, 0, .01, .02, 0, .01], [2.80, .004, .866, .006, .025, 0, .006, .03, 0, 0, .03, 0, 0], [3.8]],
      arms: [[[0, 'hang'], [.28, 'hang'], [1.08, PAT, [.03, .05, .08]], [1.84, PAT], [2.92, 'home', [0, .05, .05]], [3.8, 'home']], [[0, CARRY], [2.02, CARRY], [2.62, 'home', [0, .02, 0]], [3.8, 'home']]], tip: [[0, ...HUNG], [2.0, ...HUNG], [2.52, ...TIP], [3.8, ...TIP]],
      live: [(ph, t) => { const y = pats(t); return [-y, -y, 0, 0, y, 0]; }, (ph, t) => { const w = bell(t - 2.86, .20); return [.10 * w, .12 * w, .08 * w, 0, 0, 0]; }],
      gaze: [[0, 0, .16, .02], [.62, -.34, .24, .02], [1.70, -.36, .24, .03], [2.05, -.24, .08, .01], [2.55, 0, .10], [3.10, 0, -.02], [3.8, 0, 0]], eyes: [[0, 0, .10], [.40, -.50, .30], [1.75, -.50, .25], [2.05, -.10, 0], [2.6, 0, 0], [3.8, 0, 0]], blink: [.48, 2.16, 3.24],
    }, { hit: 1.28 / 3.8, taps: [1.28 / 3.8, 1.66 / 3.8], starts: 'gait', side: -1, hand: [-.25, 1.10, .08] }),

    // A long breath that lifts the shoulders and lets them down again onto the cane.
    asleep: act(K, C, 5.2, 12, {
      loop: true, sat: 1, still: .7, wind: 3.0, follow: 0, tor: [nap(0), nap(1.4, -.012), nap(3.6, .016), nap(5.2)], arms: [[[0, ONTOP]], [[0, HELD]]], tip: [[0, ...NAP_TIP], [5.2, ...NAP_TIP]],
      gaze: [[0, ...NAP], [1.5, .06, .705, .095], [3.7, .065, .775, .11], [5.2, ...NAP]], face: [[0, .0002, .03], [5.2, .0002, .03]], shrug: (t) => .030 * Math.sin(TAU * t / 5.2), blink: shut(0, 5.2),
    }, { seated: true, starts: 'asleep', ends: 'asleep' }),
    wake,

    // Every step has to be decided on.
    heavyWalk: gait(K, C, { G: { stride: .78, T: 1.72, track: .074, toeOut: .15, lift: .020, push: .30, strike: .11, heel: .38, yaw: .035, chest: .025, roll: .032, shift: .018, lean: .020, arm: .08, sling: 0, sway: .020 }, stand: { h: .950 }, S: { post: [.165, .215, .30], shrug: -.05 }, beats: [{ i: 0, at: 0, swing: .36 }, { i: 1, at: .53, swing: .39, dz: -.02 }] },
      { arms: [[[0, 'hang']], [[0, 'cane']]], walkTip: () => 1, gaze: [[0, 0, .30, .01], [.52, .02, .35, -.01], [1, 0, .30, .01]], blink: [.7] }, 22),
    // First the head, then for a moment nothing, then the shoulders and the knees.
    sink: act(K, C, 3.6, 15, {
      cut: [[0, 0], [.80, .60], [1.40, .95], [2.80, 2.15], [3.6, 2.8]],
      follow: .08, wind: 1.5, rows: [[0], [.80, .002, .8780, -.009, .01, 0, .008, .025, 0, 0, .035, 0, 0], [1.40, .004, .8790, -.009, .005, 0, .010, .010, 0, 0, .010, 0, 0], [2.35, .012, .8500, -.001, .055, 0, .015, .090, 0, .02, .105, 0, .02], [2.80, .013, .8450, 0, .064, 0, .016, .107, 0, .02, .118, 0, .02], bow(3.6)],
      arms: [[[0, 'home']], [[0, 'home']]], live: [(ph, t) => { const w = bell(t - 2.40, .40); return [.16 * w, .18 * w, 0, 0, 0, 0]; }, (ph, t) => { const w = bell(t - 2.30, .45); return [.10 * w, .12 * w, .08 * w, 0, 0, 0]; }],
      gaze: [[0, 0, 0], [.90, .01, .26, .01], [1.40, .01, .22, .01], [2.60, .02, .46, .05], [3.6, ...BOW]], face: [[0, 0, 0], [2.4, -.0004, .08], [3.6, -.0002, .06]], shrug: (t) => .035 * bell(t - 1.36, .34) - .10 * ss(1.55, 2.60, t), blink: [.70, ...shut(1.90, 2.90)],
    }, { ends: 'bowed' }),
    // He stands on the cane. One breath in the middle does not come out evenly.
    bowed: act(K, C, 6.2, 11, {
      loop: true, follow: .06, wind: 1.6, rows: [bow(0), [2.1, .004, .8485, .001, .06, .01, .018, .092, 0, .015, .100, 0, .02], [2.7, .004, .8475, .001, .06, .01, .018, .108, 0, .015, .122, 0, .02], [4.4, .018, .8480, 0, .06, -.01, .011, .102, 0, .025, .112, 0, .02], bow(6.2)],
      arms: [[[0, 'home']], [[0, 'home']]], gaze: [[0, ...BOW], [1.9, .04, .39, .04], [2.8, .03, .45, .06], [4.6, -.01, .43, .05], [6.2, ...BOW]], face: [[0, -.0002, .06], [2.6, -.0008, .10], [6.2, -.0002, .06]], shrug: (t) => -.10 + .030 * bell(t - 2.1, .30), blink: [1.0, ...shut(2.35, 3.30), 5.1],
    }, { starts: 'bowed', ends: 'bowed' }),
    // The hand comes over the eyes, stays, is drawn down the face. When it is gone the back is straight.
    harden: act(K, C, 6.4, 17, {
      cut: [[0, 0], [.20, .08], [1.18, .90], [2.75, 1.75], [3.70, 2.55], [4.75, 3.40], [6.4, 4.6]],
      follow: .08, wind: 1.4, rows: [bow(0), [.90, .010, .8480, 0, .06, 0, .015, .105, .02, .02, .120, .02, .02], [1.90, .010, .8460, .001, .065, 0, .015, .118, .02, .02, .135, .02, .02], [3.05, .010, .8475, .001, .060, 0, .015, .105, .01, .02, .120, .01, .02], [3.75, .006, .8640, -.004, .030, 0, .012, .050, 0, .01, .060, 0, .01], [4.60, .000, .8835, -.012, -.010, 0, .008, -.035, 0, 0, -.045, 0, 0], [5.30, 0, .8820, -.011, -.005, 0, .008, -.020, 0, 0, -.025, 0, 0], [6.4]],
      arms: [[[0, 'home'], [.20, 'home'], [1.18, EYES, [.05, .02, .10]], [2.75, EYES], [3.50, JAW], [3.68, JAW], [4.75, 'home', [.04, 0, .08]], [6.4, 'home']], [[0, 'home']]],
      live: [(ph, t) => { const w = ss(1.2, 1.5, t) * ss(2.9, 2.6, t); return [.08 * w, .10 * w, .05 * w, 0, .004 * w * Math.sin(TAU * t / 1.4), 0]; }, (ph, t) => { const w = bell(t - 4.55, .40); return [.14 * w, .16 * w, .10 * w, 0, 0, 0]; }],
      gaze: [[0, ...BOW], [1.10, .03, .46, .03], [2.60, .02, .48, .02], [3.40, .01, .34, .01], [4.45, 0, -.06], [5.30, 0, -.03], [6.4, 0, 0]], eyes: [[0, .02, .42], [2.8, .02, .45], [3.60, 0, 0], [6.4, 0, 0]], face: [[0, -.0002, .06], [2.0, -.0012, .12], [3.60, -.0004, .02], [4.50, -.0016, -.09], [5.40, -.0012, -.07], [6.4, 0, 0]], shrug: (t) => -.10 * ss(4.20, 2.95, t), blink: [...shut(.95, 3.56), 5.55],
    }, { starts: 'bowed', hand: [.03, 1.42, .30] }),
  };
}

export const ENTRY_B = { tough, nerd, elder };
