// HOW THEY COME IN, part A: the executive, the elegant one, the heavy. Clips only; entrances.js stages them. Nobody speaks.
//
//   ENTRY_A[id](C, K) -> { clipName: clip }     C = the client as cast() makes him, K = the engine of clients.js (never import it here: that is a cycle)
//
// Fields besides those of the engine:
//   stride        gaits: metres per loop, negative = walks backwards. Actor speed = metres per second * dur / |stride|.
//   hit, free     phase of the blow (sound, dust, lamp, a man stopping); of the moment a hand lets go of what it carried.
//   starts, ends  the pose at either end: 'stand', or the name of the clip it joins without a seam. 'phone' = standing, phone at the ear. 'hurt' = standing bent to the left, hand on the side.
//   hand          [side (+ = their left), height, forward] in metres from the actor's spot. wall = metres straight ahead to the steel.
//   travel.yaw    collect ends turned round on the spot: add travel.yaw to the actor's yaw and play the next clip with fade 0, in the same frame.
// Signs: legs and trunk bend forward with +x; the face turns to their left with +y; the crown tips to their right with +z.

const NONE = [0, 0, 0, 0, 0, 0];
/** The same person with another gait or bearing. Everything measured on the body stays. */
const variant = (C, S = {}, G = {}) => ({ ...C, S: { ...C.S, ...S, G: { ...C.S.G, ...G } } });
const tag = (c, more) => ({ ...c, starts: 'stand', ends: 'stand', ...more });
/** Nearest phase that is really baked, so a blow is not averaged away between two rows. Same count as clip() in clients.js. */
const snap = (dur, fps, ph) => { const n = Math.max(12, Math.round(dur * fps * .82)) - 1; return Math.round(ph * n) / n; };
/** Eyes kept shut from a to b (seconds): blinks laid end to end. */
const shut = (a, b, dur) => { const o = []; for (let t = a; t <= b; t += .05) o.push(t / dur); return o; };
const spin = (p, y) => ({ ...p, x: p.x * Math.cos(y) + p.z * Math.sin(y), z: p.z * Math.cos(y) - p.x * Math.sin(y), yaw: p.yaw + y });
const feetOf = (C) => C.S.stand.feet.map(([x, z, yaw]) => ({ x: x * C.D.fit.k, z: z * C.D.fit.k, yaw }));
/** A height on the face (chin 0, crown .24) counted from the shoulder, the way handPoses does it. */
const faceUp = (C) => (h) => (C.D.fit.at.head.y - C.D.fit.at.lUpperArm.y) / C.D.fit.k + h;
/** The whole pose turned round the actor's spot. Only the root hangs in the room; everything else hangs on it. */
const turned = (pose, y) => { const c = Math.cos(y), s = Math.sin(y); return (ph, P) => pose(ph, {
  rot: (n, rx = 0, ry = 0, rz = 0) => P.rot(n, rx, n === 'root' ? ry + y : ry, rz),
  move: (n, x = 0, v = 0, z = 0) => (n === 'root' ? P.move(n, x * c + z * s, v, z * c - x * s) : P.move(n, x, v, z)),
}); };

/**
 * A walk that loops. o: cycles (loops of two steps each, so nothing in the face returns with every pace), back (walks backwards),
 * legs: [left, right] { at: lands at this part of the cycle, swing: part of the cycle in the air, reach: how far ahead of the body it lands, G: own footwork, drag: the toe never leaves the floor }.
 */
function gait(K, C, sp, o = {}, fps = 30) {
  const { footfalls, clip } = K, { S: { G }, D: { fit: D } } = C, k = D.k, n = o.cycles || 1, S = G.stride * k * (o.back ? -1 : 1);
  const legs = [0, 1].map((i) => ({ at: i / 2, swing: .40, reach: .27, G: {}, drag: false, ...((o.legs && o.legs[i]) || {}) }));
  const from = legs.map((l, i) => ({ x: (i ? -1 : 1) * G.track * k, z: S * (-3 + l.at + l.reach), yaw: (i ? -1 : 1) * G.toeOut })), steps = [];
  for (let c = -2; c < n + 3; c++) legs.forEach((l, i) => { const t1 = (c + l.at) * G.T; steps.push({ i, x: from[i].x, z: S * (c + l.at + l.reach), yaw: from[i].yaw, t0: t1 - l.swing * G.T, t1 }); });
  const foot = legs.map((l) => footfalls(D, { ...G, ...l.G }, from, steps));
  const plan = (i, t) => { const f = foot[i](i, t); if (legs[i].drag && f.up > 0) { const p = Math.max(0, f.pitch); f.y = Math.max(f.y, D.ankleY * Math.cos(p) + D.ball * Math.sin(p)); } return f; };
  return { ...clip(C, { dur: n * G.T, auto: () => 1, slide: S / G.T, plan, follow: 0, blink: [.4], still: .5, ...sp }, fps), stride: S * n };
}

export const ENTRY_A = {
  // ───────────────────────── the executive ─────────────────────────
  executive(C, K) {
    const { clip, common, beat, retime, ss, bell, during, tug, TAU, PI, SPACE } = K, D = C.D.fit, k = D.k, P = C.poses, sf = feetOf(C), up = faceUp(C), sx = D.at.lUpperArm.x / k, belly = D.coat(PI / 2, D.at.lUpperArm.y - .36 * k)[2] / k, out = {};

    // 1. AMONG HIS PEOPLE. Phone in the right hand, head tipped to it, the left arm doing the walking.
    const phone = { sp: 'c', p: [-sx + .135, up(-.058), .135], f: [-.25, .62, -.72], n: [-1, 0, -.10], pole: [.6, -1, .12], c: [.62, .78, .55], lift: .06, hug: true };
    out.stridePhone = gait(K, variant(C, { stand: { ...C.S.stand, h: .985 } }, { stride: 1.66, T: .96, lean: .055, yaw: .060, chest: .050, arm: .44, push: .86, strike: .36, roll: .034, fling: .050 }), {
      arms: [[[0, 'hang']], [[0, phone]]], live: [(ph) => [0, 0, .05 * Math.sin(TAU * ph), 0, .003 * Math.sin(TAU * ph * 4), 0], null],
      gaze: [[0, .04, .05, .07], [.30, .10, .10, .09], [.62, -.04, .04, .06], [1, .04, .05, .07]], face: [[0, -.0004, -.04, 0], [.4, .0006, -.02, 0], [1, -.0004, -.04, 0]], blink: [.36, .84],
    }, { cycles: 2 }, 28);

    // Ends the call with the thumb, eyes already on us while the hand goes out beside him and simply opens.
    const read = { sp: 'c', p: [-.045, -.215, .275], f: [-.34, .52, .78], n: [-.40, .62, -.62], pole: [.8, -1, -.1], c: [.50, .62, .40] };
    const give = { sp: 'h', p: [.300, -.335, .030], f: [.78, -.16, .36], n: [-.10, .92, .34], pole: [.35, -1, -.7], c: [.55, .66, .50], fwd: -.06 }, given = { ...give, p: [.285, -.350, .040], c: [.06, .10, .02] };
    out.phoneAway = tag(clip(C, {
      dur: 2.6, once: true, arms: [[[0, 'hang'], [.46, 'hang'], [.82, 'home', [.05, .03, -.02]], [1, 'home']], [[0, phone], [.06, phone], [.24, read, [.03, -.02, .06]], [.31, read], [.48, give, [.06, .02, .04]], [.54, give], [.62, given], [.86, 'home', [.03, 0, .03]], [1, 'home']]],
      live: [(ph) => [0, 0, .45 * bell(ph - .285, .025), 0, 0, 0], null],
      pel: [[0, 0, 0, .012, .02, 0, 0], [.18, 0, -.004, .020, .02, 0, 0], [.42, .010, 0, 0, -.01, -.04, 0], [.70, .004, 0, 0, 0, -.01, 0], [1, ...NONE]], tor: [[0, .02, 0, 0, .02, 0, 0], [.24, .03, .02, 0, .02, .02, 0], [.50, 0, -.05, .02, 0, -.07, .02], [.80, 0, 0, 0, -.01, 0, 0], [1, ...NONE]],
      gaze: [[0, .04, .05, .07], [.10, .02, .10, .05], [.24, -.05, .30, .02], [.31, -.05, .28, .02], [.44, .03, .01, 0], [.66, .02, -.02, -.01], [1, 0, 0, 0]], eyes: [[0, .04, .05], [.07, -.08, .34], [.28, -.08, .36], [.35, .02, 0], [1, 0, 0]], follow: .10, blink: [.045, .33, .76],
    }, 22), { starts: 'phone', free: snap(2.6, 22, .57), hit: snap(2.6, 22, .285), hand: [-.62, 1.08, .06] });

    // Two fingers, no higher than the breast pocket. He looks away before the hand is down: it is settled.
    const flickA = { sp: 'c', p: [.055, -.235, .255], f: [-.34, -.42, .84], n: [-.15, -.84, -.46], pole: [.9, -1, -.2], c: [.30, .55, .30] }, flickB = { sp: 'c', p: [.115, -.200, .285], f: [.44, .22, .87], n: [-.10, -.96, .22], pole: [.9, -1, -.2], c: [.02, .30, .20], fwd: .04 };
    out.dismiss = tag(clip(C, {
      dur: 2.0, once: true, arms: [null, [[0, 'home'], [.06, 'home'], [.30, flickA, [.04, .01, .04]], [.44, flickB], [.56, flickB], [.88, 'home', [.03, 0, .04]], [1, 'home']]], live: [(ph) => [.10 * bell(ph - .47, .03), .14 * bell(ph - .47, .03), 0, 0, -.010 * bell(ph - .50, .04), 0], null],
      tor: [[0, ...NONE], [.24, 0, -.04, 0, 0, -.05, 0], [.46, .01, -.06, 0, .01, -.08, .01], [.74, 0, 0, 0, 0, 0, 0], [1, ...NONE]], gaze: [[0, 0, 0, 0], [.22, -.34, .02, .02], [.42, -.36, .06, .03], [.60, -.02, 0, 0], [1, 0, 0, 0]], eyes: [[0, 0, 0], [.10, -.48, .02], [.42, -.42, .04], [.50, .03, 0], [1, 0, 0]], blink: [.49], follow: .12,
    }, 24), { hit: snap(2.0, 24, .44) });

    // 2. STRAIGHT AT THE TABLE. Shoulders up, fists shut, the head in front of the feet.
    const shutFist = { ...P.hang, p: [P.hang.p[0] + .030, P.hang.p[1] + .035, P.hang.p[2]], c: [1.15, 1.25, .85] };
    out.storm = gait(K, variant(C, { post: [.030, .012, .07], brood: .025, shrug: .035, stand: { ...C.S.stand, h: .984 } }, { stride: 1.70, T: .92, lean: .085, arm: .46, chest: .13, yaw: .10, roll: .045, strike: .36, push: .88, lift: .060, track: .066, fling: .075 }), { arms: [[[0, shutFist]], [[0, shutFist]]], gaze: [[0, 0, .02, 0], [.5, 0, .03, 0], [1, 0, .02, 0]], face: [[0, -.0014, -.12, 0], [1, -.0014, -.12, 0]] }, {}, 32);

    const braced = [{ x: .135 * k, z: .070 * k, yaw: .22 }, sf[1]], over = [-.012, -.052, -.050, .42, -.05, .012], bent = [.13, .03, 0, .11, .02, -.012], glare = [0, .10, .02], anger = [-.0014, -.12, 0], blow = snap(1.5, 34, .317), late = blow + .013;
    // The fists are carried over the place first and then fall into it: they gather speed until the wood stops them.
    const drop = (ph, at) => (ph < .21 ? ss(.03, .20, ph) : Math.max(0, 1 - ((ph - .21) / (at - .21)) ** 2)), fall = (at) => (ph) => { const u = drop(ph, at); return [0, 0, 0, .030 * u, .27 * u, -.17 * u]; };
    out.slam = tag(clip(C, {
      dur: 1.5, once: true, from: sf, steps: [{ i: 0, ...braced[0], t0: .13, t1: .43, lift: .050 }], arms: [[[0, 'home'], [.15, 'fists', [.09, .02, .05]], [1, 'fists']], [[0, 'home'], [.15, 'fists', [.06, .02, .03]], [1, 'fists']]], live: [fall(blow), fall(late)],
      pel: [[0, ...NONE], [.16, 0, .003, -.018, -.07, .02, 0], [blow, -.006, -.040, -.040, .34, -.03, 0], [.42, -.012, -.066, -.052, .46, -.05, .012], [.66, ...over], [1, ...over]], tor: [[0, ...NONE], [.18, -.06, .02, 0, -.08, .03, 0], [blow, .08, 0, 0, .06, 0, 0], [.43, .17, .03, 0, .16, .03, -.012], [.70, ...bent], [1, ...bent]],
      gaze: [[0, 0, 0, 0], [.17, 0, -.05, 0], [blow, 0, .06, 0], [.45, 0, .22, .03], [.72, ...glare], [1, ...glare]], eyes: [[0, 0, 0], [1, 0, 0]], shrug: (ph) => .05 * bell(ph - .17, .07) + .045 * bell(ph - blow - .05, .05), face: [[0, 0, 0, 0], [.18, ...anger], [1, ...anger]], blink: [blow + .02],
    }, 34), { ends: 'slamHold', hit: blow, hand: [-.235, SPACE.table, .36] });

    out.slamHold = tag(clip(variant(C, { breath: 2.5 }), {
      dur: 5.0, wind: 2.4, from: braced, arms: [[[0, 'fists']], [[0, 'fists']]], pel: [[0, ...over], [.45, -.020, -.056, -.047, .43, -.06, .016], [.75, -.004, -.054, -.050, .43, -.04, .006], [1, ...over]], tor: [[0, ...bent], [.40, .14, .03, 0, .13, .03, -.018], [.72, .15, .02, 0, .13, .01, 0], [1, ...bent]],
      gaze: [[0, ...glare], [.26, -.06, .11, .03], [.48, .05, .09, .01], [.64, .02, .30, 0], [.78, .02, .27, 0], [1, ...glare]], eyes: [[0, 0, 0], [.50, .04, 0], [.60, .02, .36], [.76, .02, .32], [.84, 0, 0], [1, 0, 0]], face: [[0, ...anger], [1, ...anger]], blink: [.18, .585, .83],
    }, 15), { starts: 'slamHold', ends: 'slamHold', hand: [-.235, SPACE.table, .36] });

    // Lets the breath go, pushes off the wood, foot back under him; both hands take the jacket by its edges, one short pull, and it hangs right again.
    const edge = { sp: 'c', p: [-sx + .125, -.335, belly + .062], f: [-.52, -.72, -.30], n: [-.20, -.15, -1], pole: [1, -.45, -.35], c: [.72, .85, .70], hug: true };
    const pull = (ph) => { const a = tug(ph, .56, .040) + .45 * tug(ph, .655, .030); return [.08 * a, .08 * a, .05 * a, 0, -.050 * a, .006 * a]; };
    const recoverT = beat([[0, 0], [.35, .22], [1.42, 1.02], [2.66, 1.98], [3.8, 2.75]]);
    out.recover = tag(clip(C, retime({
      dur: 3.8, once: true, from: braced, steps: [{ i: 0, ...sf[0], t0: .98, t1: 1.42, lift: .034 }], live: [pull, (ph) => pull(ph - .012)],
      arms: [[[0, 'fists'], [.14, 'fists'], [.32, 'loose', [.04, .02, 0]], [.47, edge, [.03, .02, .04]], [.70, edge], [.90, 'home', [.05, .03, .02]], [1, 'home']], [[0, 'fists'], [.11, 'fists'], [.29, 'loose', [.03, .02, 0]], [.45, edge, [.03, .02, .04]], [.69, edge], [.86, 'home', [.03, .02, .03]], [1, 'home']]],
      pel: [[0, ...over], [.09, -.012, -.064, -.050, .46, -.05, .012], [.30, -.020, -.016, -.016, .10, -.02, 0], [.44, 0, 0, 0, -.02, 0, 0], [.62, .006, 0, .004, 0, 0, 0], [1, ...NONE]], tor: [[0, ...bent], [.09, .17, .03, 0, .15, .02, 0], [.33, .05, 0, 0, .05, 0, 0], [.50, -.02, 0, 0, -.04, 0, 0], [.60, .01, 0, 0, -.01, 0, 0], [.80, -.01, 0, 0, -.02, 0, 0], [1, ...NONE]],
      gaze: [[0, ...glare], [.10, 0, .32, .02], [.24, -.04, .24, 0], [.42, .05, -.03, -.05], [.55, -.04, -.07, .06], [.70, 0, -.02, 0], [1, 0, 0, 0]], eyes: [[0, 0, 0], [.07, 0, .40], [.26, -.04, .28], [.36, 0, 0], [1, 0, 0]], shrug: (ph) => .055 * tug(ph, .52, .05) - .015 * tug(ph, .62, .05), face: [[0, ...anger], [.40, -.0004, -.04, 0], [1, 0, 0, 0]], blink: [.085, .34, .74],
    }, recoverT), 27), { starts: 'slamHold' });

    // 3. HE HAS BEEN SITTING THERE. Forearms on the thighs, hands folded between the knees. Only a thumb moves.
    const dark = variant(C, { lap: ['lapUnder', 'lap'] }), fold = { ...P.lap, p: [.080, .158, .312], f: [-.84, -.34, .42] }, foldU = { ...P.lapUnder, p: [.090, .138, .298], f: [-.88, -.28, .38] }, low = [0, 0, 0, .21, 0, 0], round = [.17, .02, 0, .17, .02, 0], down = [0, .62, .02];
    out.sitDark = tag(clip(dark, {
      dur: 6.6, sat: 1, arms: [[[0, foldU]], [[0, fold]]], live: [(ph) => { const w = during(.30, .72, ph); return [0, .04 * w * Math.sin(TAU * ph * 4), .22 * w * Math.sin(TAU * ph * 4), 0, 0, 0]; }, null],
      pel: [[0, ...low], [1, ...low]], tor: [[0, ...round], [.45, .18, .03, .01, .19, .03, .01], [1, ...round]], gaze: [[0, ...down], [.40, -.05, .66, .04], [.70, .04, .64, 0], [1, ...down]], blink: [.24, .66],
    }, 12), { starts: 'sitDark', ends: 'sitDark', seated: true });
    // The eyes find us first. The head follows when it has decided to, the back last of all.
    const lookUpT = beat([[0, 0], [.35, .15], [.92, .55], [2.5, 1.75], [4.3, 2.95], [5.4, 3.7]]);
    out.lookUp = tag(clip(dark, retime({
      dur: 5.4, once: true, sat: 1, arms: [[[0, foldU], [.56, foldU], [.80, 'home', [.02, .02, -.01]], [1, 'home']], [[0, fold], [.52, fold], [.75, 'home', [.02, .03, -.01]], [1, 'home']]],
      pel: [[0, ...low], [.40, ...low], [.82, ...NONE], [1, ...NONE]], tor: [[0, ...round], [.30, ...round], [.62, .10, .02, 0, .06, .02, 0], [.88, -.01, 0, 0, -.02, 0, 0], [1, ...NONE]],
      gaze: [[0, ...down], [.17, ...down], [.46, .03, .15, .04], [.58, .02, .12, .04], [.80, 0, -.02, 0], [1, 0, 0, 0]], eyes: [[0, 0, .62], [.09, 0, .62], [.17, .02, .10], [.26, 0, .02], [1, 0, 0]], blink: [.085, .32, .66], face: [[0, -.0006, -.02, 0], [.20, .0010, 0, 0], [.5, -.0004, -.04, 0], [1, 0, 0, 0]],
    }, lookUpT), 22), { starts: 'sitDark', ends: 'seated', seated: true });
    // No table in front of that chair, so the hands of the seated clips live in the lap instead: same names, same length.
    const chairOnly = common(dark); out.seated = chairOnly.seated; out.standUp = chairOnly.standUp;

    // 4. BACK FIRST. Out of the corridor's light, one hand still where the edge of the door was.
    const trail = { sp: 'c', p: [.020, -.150, .345], f: [-.12, .50, .86], n: [-.10, -.72, .68], pole: [.7, -1, -.2], c: [.14, .22, .15], fwd: .08 }, guard = { sp: 'c', p: [.015, -.300, .250], f: [-.35, .10, .93], n: [-.55, -.80, 0], pole: [.8, -1, -.4], c: [.35, .42, .25] };
    out.backIn = gait(K, variant(C, { post: [.045, .030, .09], shrug: .03, stand: { ...C.S.stand, h: .972 } }, { stride: .72, T: .94, lean: .02, arm: .06, yaw: .05, chest: .03, roll: .030, track: .080, lift: .044, push: .45, strike: 0, fling: .03 }), {
      arms: [[[0, guard]], [[0, trail]]], move: () => -.5, gaze: [[0, 0, .05, 0], [.30, .16, .04, -.02], [.66, -.14, .07, .02], [1, 0, .05, 0]], eyes: [[0, 0, .02], [.22, .30, .02], [.40, .26, .02], [.58, -.26, .04], [.80, -.20, .04], [1, 0, .02]], face: [[0, .0010, .08, 0], [1, .0010, .08, 0]], blink: [.50],
    }, { cycles: 2, back: true }, 24);

    // Both palms on the steel, the weight behind them, the forehead a hand's breadth off it. Three breaths too many.
    const WALL = .42, palmR = { sp: 'w', scale: false, p: [.205, 1.437, WALL - .032], f: [-.14, 1, .02], n: [0, -.02, 1], pole: [.75, -1, -.35], c: [.02, .05, .05], lift: .05 }, palmL = { ...palmR, p: [.245, 1.277, WALL - .032], f: [-.24, 1, .02], lift: .01 };
    const lean = [.010, -.018, .030, .16, .02, .010], stoop = [.08, .02, 0, .10, .02, .01], brow = [.04, .42, .05], worn = [-.0010, .08, 0];
    out.doorPress = tag(clip(variant(C, { breath: 1.75 }), {
      dur: 5.2, wind: 2.0, arms: [[[0, palmL]], [[0, palmR]]], pel: [[0, ...lean], [.40, .006, -.020, .036, .175, .02, .006], [.72, .014, -.019, .031, .165, .02, .014], [1, ...lean]], tor: [[0, ...stoop], [.42, .09, .02, 0, .115, .02, 0], [1, ...stoop]],
      gaze: [[0, ...brow], [.24, .07, .40, .06], [.48, 0, .47, .02], [.76, 0, .45, .03], [1, ...brow]], face: [[0, ...worn], [1, ...worn]], blink: [.12, ...shut(2.5, 3.6, 5.2), .90],
    }, 13), { starts: 'doorPress', ends: 'doorPress', wall: WALL, hand: [-.205, 1.52, WALL] });

    // The right hand comes off the door and goes to the knot: left, right, down. The chin gets out of its way. Then the other hand can leave too.
    const loosenTieT = beat([[0, 0], [.25, .10], [.94, .65], [2.23, 1.70], [3.6, 2.7]]);
    out.loosenTie = tag(clip(C, retime({
      dur: 3.6, once: true, arms: [[[0, palmL], [.54, palmL], [.80, 'home', [.07, .02, -.03]], [1, 'home']], [[0, palmR], [.07, palmR], [.26, 'tie', [.05, -.05, -.03]], [.62, 'tie'], [.84, 'home', [.04, 0, .04]], [1, 'home']]],
      live: [(ph) => { const a = tug(ph, .36, .035), b = tug(ph, .45, .035), c = ss(.50, .57, ph) * ss(.72, .62, ph); return [.12 * (a + b + c), .12 * (a + b + c), .1 * c, .022 * a - .022 * b, -.012 * (a + b) - .050 * c, .012 * c]; }, null],
      pel: [[0, ...lean], [.20, .012, -.012, .022, .10, -.02, .010], [.56, .010, -.004, .006, .02, 0, .004], [.82, 0, 0, 0, 0, 0, 0], [1, ...NONE]], tor: [[0, ...stoop], [.22, .05, .05, 0, .06, .05, 0], [.40, .02, .02, 0, 0, .02, 0], [.60, .04, 0, 0, .03, 0, 0], [.80, 0, 0, 0, -.01, 0, 0], [1, ...NONE]],
      gaze: [[0, ...brow], [.10, .04, .34, .04], [.28, 0, .04, 0], [.36, -.13, -.10, .12], [.45, .13, -.12, -.12], [.55, 0, -.06, 0], [.70, .02, .16, .02], [.88, 0, .02, 0], [1, 0, 0, 0]], face: [[0, ...worn], [.40, -.0014, -.04, 0], [.66, .0004, .05, 0], [1, 0, 0, 0]], blink: [.05, .33, ...shut(2.12, 2.5, 3.6), .90], shrug: (ph) => .035 * ss(.48, .60, ph) * ss(.76, .64, ph),
    }, loosenTieT), 26), { starts: 'doorPress', wall: WALL });

    // One long breath with the eyes shut, the knot put back where it belongs, and he turns round: five steps on the spot, the man we know.
    // Made twice, once seen from the start and once from the end; in the middle of the turn both are the same pose, so either end is exactly `stand`.
    const turnDur = 5.4, walkRound = [{ i: 0, x: .055, z: -.082, yaw: 1.05, t0: 2.62, t1: 3.02 }, { i: 1, x: .020, z: .108, yaw: 1.75, t0: 3.05, t1: 3.45 }, { i: 0, x: -.083, z: -.056, yaw: 2.55, t0: 3.48, t1: 3.88 }, { i: 1, ...spin(sf[1], PI), t0: 3.90, t1: 4.28 }, { i: 0, ...spin(sf[0], PI), t0: 4.30, t1: 4.64 }];
    const T = beat([[0, 0], [.54, .30], [1.13, .75], [1.90, 1.20], [2.62, 1.65], [4.64, 3.38], [5.4, 4.0]]), half = (y, auto) => clip(C, retime({
      dur: turnDur, once: true, auto, move: () => .3, follow: .16, from: sf.map((f) => spin(f, y)), steps: walkRound.map((q) => spin(q, y)),
      arms: [[[0, 'home'], [.40, 'home'], [.50, 'go', [.04, .02, .02]], [.82, 'go'], [1, 'home', [.04, .02, .02]]], [[0, 'home'], [.10, 'home'], [.21, 'tie', [.03, .02, .04]], [.35, 'tie'], [.47, 'go', [.03, 0, .04]], [1, 'home']]],
      live: [(ph) => { const a = ss(.22, .27, ph) * ss(.37, .33, ph); return [.10 * a, .10 * a, 0, .006 * tug(ph, .30, .02), .024 * a, -.006 * a]; }, null],
      pel: [[0, ...NONE], [.12, 0, .002, -.006, -.02, 0, 0], [.40, ...NONE], [1, ...NONE]], tor: [[0, ...NONE], [.13, -.025, 0, 0, -.05, 0, 0], [.26, -.01, 0, 0, -.02, 0, 0], [.42, ...NONE], [1, ...NONE]], shrug: (ph) => .045 * bell(ph - .13, .06) - .012 * bell(ph - .25, .06),
      gaze: [[0, y, 0, 0], [.12, y, -.08, 0], [.22, y + .06, -.08, -.05], [.31, y - .05, -.09, .05], [.40, y, .04, 0], [.49, y + .42, .10, 0], [.60, y + 1.45, .06, 0], [.73, y + 2.62, .03, 0], [.84, y + PI, 0, 0], [1, y + PI, 0, 0]], blink: [...shut(.30, .95, turnDur), .385, .52, .80], face: [[0, 0, 0, 0], [.14, .0008, .03, 0], [.34, -.0004, -.03, 0], [1, 0, 0, 0]],
    }, T), 24), seam = T.ph(.88), first = half(0, (ph) => ss(.42, .48, ph)), second = half(-PI, (ph) => ss(1, .89, ph)), after = turned(second.pose, PI);
    out.collect = tag({ ...first, pose: (ph, B) => (ph < seam ? first.pose(ph, B) : after(ph, B)), travel: { from: [0, 0], to: [0, 0], yaw: PI } }, {});
    return out;
  },

  // ───────────────────────── the elegant one ─────────────────────────
  elegant(C, K) {
    const { clip, beat, retime, ss, bell } = K, k = C.D.fit.k, sf = feetOf(C), out = {};

    // 1. AFTER THE SEARCH. She takes the room in once, corner by corner: the eyes are there long before the chin. The guards are not part of it.
    const surveyT = beat([[0, 0], [.40, .25], [1.23, .95], [2.02, 1.35], [3.25, 2.45], [4.03, 2.85], [5.04, 3.65], [5.6, 4.0]]);
    out.survey = tag(clip(C, retime({
      dur: 5.6, once: true, follow: .24, pel: [[0, ...NONE], [.24, .012, 0, 0, 0, .05, .010], [.40, .012, 0, 0, 0, .05, .010], [.62, -.020, -.002, 0, 0, -.05, -.014], [.78, -.018, -.002, 0, 0, -.04, -.012], [1, ...NONE]],
      gaze: [[0, 0, 0, 0], [.07, 0, -.01, 0], [.22, .60, -.02, .02], [.36, .68, 0, .03], [.58, -.52, .02, -.02], [.72, -.60, .01, -.03], [.90, 0, -.01, 0], [1, 0, 0, 0]], eyes: [[0, 0, 0], [.09, .74, -.01], [.33, .80, .01], [.42, -.62, .04], [.70, -.72, .01], [.78, .02, 0], [1, 0, 0]], blink: [.385, .765], face: [[0, 0, 0, 0], [.30, .0006, 0, 0], [.66, -.0004, -.02, 0], [1, 0, 0, 0]],
    }, surveyT), 19), {});

    // 2. ALREADY THERE, her back to us. Joins `turnBack` (and `away`): same feet, same hands. Once the chin moves a little toward the shoulder. She has heard.
    const AWAY = 2.65, turnedFeet = [{ x: -.080 * k, z: -.045 * k, yaw: 2.80 }, { x: .080 * k, z: .050 * k, yaw: 2.50 }];
    out.backStill = tag(clip(C, {
      dur: 8.0, auto: () => 1, move: () => 0, from: turnedFeet, still: .3, wind: .8, gaze: [[0, AWAY, .02, 0], [.30, AWAY + .03, .13, .02], [.50, AWAY + .02, .12, .02], [.62, AWAY - .20, .04, -.02], [.76, AWAY - .22, .04, -.02], [1, AWAY, .02, 0]], blink: [.45], travel: { from: [0, 0], to: [0, 0], yaw: AWAY },
    }, 10), { starts: 'turnBack', ends: 'turnBack' });

    // 3. ON THE THRESHOLD. Nothing but the eyes and one slow change of leg. She can wait longer than the room can.
    out.threshold = tag(clip(C, {
      dur: 7.4, still: .5, pel: [[0, ...NONE], [.34, .010, 0, 0, 0, .02, .008], [.56, -.032, -.004, .002, 0, -.05, -.026], [.84, -.028, -.003, .002, 0, -.04, -.022], [1, ...NONE]], tor: [[0, ...NONE], [.40, -.010, 0, 0, -.015, 0, 0], [.60, -.006, .02, .010, -.010, .03, .006], [1, ...NONE]],
      gaze: [[0, 0, 0, 0], [.22, .12, -.02, .01], [.44, .14, -.02, .02], [.62, -.16, 0, -.02], [.80, -.14, .01, -.03], [1, 0, 0, 0]], eyes: [[0, 0, 0], [.10, .42, -.01], [.34, .46, .02], [.46, -.40, .03], [.72, -.46, .01], [.84, 0, 0], [1, 0, 0]], blink: [.41, .82],
    }, 11), {});
    // The hands part, the weight goes back onto the right leg, over to the left, and the right heel is already up: go straight on with `walk` at phase .10.
    out.stepIn = tag(clip(C, {
      dur: 1.8, once: true, from: sf, steps: [{ i: 1, x: sf[1].x, z: sf[1].z + .52, yaw: -.10, t0: 1.82, t1: 2.26 }], arms: [[[0, 'home'], [.14, 'home'], [.80, 'go', [.03, .01, .02]], [1, 'go']], [[0, 'home'], [.06, 'home'], [.68, 'go', [.04, .02, .03]], [1, 'go']]],
      pel: [[0, ...NONE], [.36, -.014, -.002, -.012, 0, -.03, -.014], [.80, .020, -.004, .026, .012, .02, .020], [1, .026, -.008, .046, .02, .04, .024]], tor: [[0, ...NONE], [.36, -.02, 0, 0, -.02, 0, 0], [1, 0, -.02, 0, 0, -.03, 0]], gaze: [[0, 0, 0, 0], [.24, 0, -.045, 0], [.60, 0, -.030, 0], [1, 0, 0, 0]], eyes: [[0, 0, 0], [1, 0, 0]], blink: [.12],
    }, 24), { ends: 'walk', join: .10 });

    // 4. NOT TODAY. Fast, and yet nothing about her goes up and down.
    out.glide = gait(K, variant(C, { stand: { ...C.S.stand, h: .974 } }, { stride: 1.50, T: .94, lean: .026, roll: .030, shift: .004, yaw: .10, chest: .050, arm: .19, fling: .105, sway: .030, lift: .046 }), { arms: [[[0, 'go']], [[0, 'go']]], gaze: [[0, 0, -.01, 0], [.5, 0, -.012, 0], [1, 0, -.01, 0]], face: [[0, -.0006, -.05, 0], [1, -.0006, -.05, 0]], blink: [] }, {}, 32);
    // The back of the hand to us, the palm to him. It goes up fast, stands absolutely still, and closes. Her head has not moved.
    const halt = { sp: 'h', p: [.150, .015, .205], f: [.05, 1, .06], n: [.14, .05, -1], pole: [.55, -1, .10], c: [.03, .08, .12], lift: .05 }, stop = snap(3.6, 22, .20);
    const silenceT = beat([[0, 0], [.80, .80], [2.20, 1.55], [3.17, 2.40], [3.6, 2.7]]);
    out.silence = tag(clip(C, retime({
      dur: 3.6, once: true, still: .6, arms: [null, [[0, 'home'], [.045, 'home'], [stop, halt, [.05, -.03, .05]], [.64, halt], [.88, 'home', [.04, .01, .04]], [1, 'home']]], live: [(ph) => { const c = ss(.50, .60, ph) * ss(.84, .70, ph); return [1.05 * c, 1.12 * c, .6 * c, 0, .014 * bell(ph - stop - .012, .018), 0]; }, null],
      tor: [[0, ...NONE], [.10, 0, .02, 0, 0, .02, 0], [.24, -.010, -.02, 0, -.018, -.03, 0], [.66, -.008, -.02, 0, -.014, -.02, 0], [1, ...NONE]], gaze: [[0, 0, 0, 0], [.22, -.04, -.035, .01], [.60, -.05, -.025, .02], [.84, 0, 0, 0], [1, 0, 0, 0]], eyes: [[0, 0, 0], [.12, -.02, 0], [.30, -.38, .03], [.50, -.40, .04], [.62, 0, 0], [1, 0, 0]], blink: [.63], face: [[0, 0, 0, 0], [.24, .0006, -.03, 0], [.62, -.0004, -.04, 0], [1, 0, 0, 0]],
    }, silenceT), 28), { hit: silenceT.ph(stop), hand: [-.32, 1.50, .22] });
    return out;
  },

  // ───────────────────────── the heavy ─────────────────────────
  heavy(C, K) {
    const { clip, beat, retime, ss, bell, tug, TAU, SPACE } = K, D = C.D.fit, k = D.k, P = C.poses, sf = feetOf(C), up = faceUp(C), sx = D.at.lUpperArm.x / k, wrap = (ph, at, w) => bell(ph - at, w) + bell(ph - at - 1, w) + bell(ph - at + 1, w), out = {};

    // 1. WITH HIS CREW. Takes the width of two men and all the time he wants.
    out.swagger = gait(K, variant(C, { post: [.010, .020, .10] }, { stride: 1.28, T: 1.24, track: .142, toeOut: .30, roll: .085, shift: .034, chest: .18, yaw: .085, arm: .31, sling: .075, lean: .012 }), { arms: [[[0, 'go']], [[0, 'go']]], tor: [[0, 0, 0, .012, 0, 0, .010], [.5, 0, 0, -.012, 0, 0, -.010], [1, 0, 0, .012, 0, 0, .010]], gaze: [[0, .03, .01, -.02], [.5, -.03, .01, .02], [1, .03, .01, -.02]] }, {}, 28);
    // One look along each wall, long enough for every face. Then the chin: out.
    const jerk = snap(4.6, 20, .655);
    const headJerkT = beat([[0, 0], [.60, .42], [1.20, .80], [1.98, 1.42], [2.44, 1.72], [3.01, 2.25], [3.50, 2.65], [4.6, 3.4]]);
    out.headJerk = tag(clip(C, retime({
      dur: 4.6, once: true, follow: .26, pel: [[0, ...NONE], [.20, .018, -.002, 0, 0, .05, .014], [.44, -.020, -.002, 0, 0, -.05, -.014], [.70, -.016, -.002, 0, 0, -.06, -.010], [1, ...NONE]], tor: [[0, ...NONE], [.59, .02, .02, 0, .02, .02, 0], [jerk + .02, -.01, -.05, .02, -.02, -.07, .03], [.80, 0, -.02, 0, 0, -.02, 0], [1, ...NONE]],
      gaze: [[0, 0, 0, 0], [.13, .58, .02, .01], [.26, .68, .04, .03], [.43, -.50, .03, 0], [.53, -.58, .05, .01], [.60, -.34, .16, -.07], [jerk, -.80, -.09, .17], [.76, -.74, -.05, .13], [.92, 0, 0, 0], [1, 0, 0, 0]], eyes: [[0, 0, 0], [.07, .78, .02], [.27, .82, .04], [.34, -.62, .04], [.70, -.74, 0], [.82, 0, 0], [1, 0, 0]],
      shrug: (ph) => .030 * bell(ph - jerk, .04), face: [[0, 0, 0, 0], [.5, -.0008, -.05, 0], [jerk, .0014, 0, 0], [.85, 0, 0, 0], [1, 0, 0, 0]], blink: [.315, .59, .84],
    }, headJerkT), 26), { hit: headJerkT.ph(jerk) });

    // 2. SOMEBODY GOT HIM. Left hand flat on the ribs, left leg only good for a moment, so the right one hurries. The toe scrapes.
    const side = { sp: 'r', p: [.268, .200, .078], f: [-.66, -.12, .74], n: [-.75, 0, -.66], pole: [.8, -.25, -1], c: [.10, .14, .15], lift: .02, hug: true }, pain = [-.0012, .06, 0], sore = [.10, .05, -.085, .06, .03, -.045];
    out.limp = gait(K, variant(C, { stand: { ...C.S.stand, h: .972 }, breath: 1.36 }, { stride: .84, T: 1.36, lean: .03, arm: .20, chest: .06, yaw: .05, roll: .050, shift: .020, lift: .046, push: .62, strike: .20, track: .118 }), {
      arms: [[[0, side]], [[0, 'loose']]], wind: 1.6, tor: [[0, ...sore], [.20, .16, .07, -.150, .09, .03, -.075], [.56, ...sore], [1, ...sore]], ride: (ph) => [.010 * wrap(ph, .20, .12), -.020 * wrap(ph, .20, .13), 0, .03 * wrap(ph, .20, .14), 0, 0],
      gaze: [[0, 0, .13, -.04], [.22, .02, .26, -.09], [.60, 0, .13, -.04], [1, 0, .13, -.04]], face: [[0, ...pain], [.22, -.0022, .10, .012], [.60, ...pain], [1, ...pain]], blink: [.21],
    }, { legs: [{ at: 0, swing: .52, reach: .06, drag: true, G: { lift: .008, push: .46, strike: 0 } }, { at: .36, swing: .27, reach: .30 }] }, 26);

    const hurt = [-.030, -.012, -.004, .06, 0, .010], hurtGaze = [0, .13, -.04], windUp = { sp: 'c', p: [-.110, -.265, .285], f: [-.80, .20, .52], n: [.05, -.45, -.90], pole: [1, -.45, .15], c: [.75, .85, .5], fwd: .10 }, shove = { sp: 'h', p: [.335, -.215, .110], f: [.80, -.10, .56], n: [.10, -1, .05], pole: [.6, -1, -.5], c: [.28, .40, .30], lift: .08, fwd: -.05 }, off = snap(2.4, 24, .32);
    // The elbow comes round and clears the arm away. It costs him: he goes over to the bad side and catches it.
    out.pushOff = tag(clip(C, {
      dur: 2.4, once: true, arms: [[[0, side]], [[0, 'loose'], [.03, 'loose'], [.19, windUp, [.02, .02, .05]], [off, shove, [.02, .04, .08]], [.44, shove], [.76, 'loose', [.04, .02, .03]], [1, 'loose']]], live: [(ph) => [0, 0, 0, .020 * bell(ph - off - .02, .035), 0, -.010 * bell(ph - off - .02, .035)], (ph) => [.12 * bell(ph - .46, .08), .12 * bell(ph - .46, .08), 0, -.010 * bell(ph - .46, .08), 0, 0]],
      pel: [[0, ...hurt], [.18, -.020, -.018, -.004, .08, .07, .010], [off, -.040, -.012, .002, .05, -.08, .004], [.48, .012, -.030, 0, .11, -.04, -.020], [.72, -.034, -.014, -.004, .07, 0, .010], [1, ...hurt]], tor: [[0, ...sore], [.18, .12, .10, -.08, .08, .12, -.04], [off, .06, -.06, -.04, .03, -.12, -.02], [.49, .17, 0, -.14, .11, 0, -.07], [.76, .11, .04, -.09, .07, .02, -.05], [1, ...sore]],
      gaze: [[0, ...hurtGaze], [.13, -.42, .12, 0], [off, -.62, .05, .03], [.42, -.58, .10, .03], [.56, -.10, .34, -.08], [.78, 0, .14, -.05], [1, ...hurtGaze]], eyes: [[0, 0, .10], [.07, -.66, .10], [.40, -.68, .06], [.50, 0, .34], [.70, 0, .06], [1, 0, .10]], face: [[0, ...pain], [off, -.0018, -.16, 0], [.50, -.0024, .10, .014], [.80, ...pain], [1, ...pain]], blink: [.10, .49, .53],
    }, 24), { starts: 'hurt', ends: 'hurt', hit: off, hand: [-.60, 1.20, .20] });

    // One arm on the table holds all of him. The left leg only touches the floor.
    const prop = [-.034, -.050, -.060, .36, -.06, .010], hung = [.16, .06, -.09, .14, .04, -.05], floor = [.03, .62, -.06];
    out.propTable = tag(clip(variant(C, { breath: 2.3 }), {
      dur: 4.6, wind: 2.3, arms: [[[0, side]], [[0, 'table']]], pel: [[0, ...prop], [.48, -.038, -.056, -.056, .375, -.06, .012], [1, ...prop]], tor: [[0, ...hung], [.50, .175, .06, -.10, .16, .04, -.055], [1, ...hung]], gaze: [[0, ...floor], [.30, .05, .70, -.08], [.58, .01, .46, -.04], [.72, .01, .48, -.04], [1, ...floor]], face: [[0, ...pain], [.40, -.0020, .10, .014], [1, ...pain]], blink: [...shut(1.2, 1.7, 4.6), .70],
    }, 14), { starts: 'propTable', ends: 'propTable', hand: [-.205, SPACE.table, .45] });
    // Up. Not yet. Up. The hand on the ribs is the last to give in.
    const forceUpT = beat([[0, 0], [.44, .28], [1.19, .92], [2.02, 1.35], [2.90, 2.15], [3.60, 2.70], [4.4, 3.2]]);
    out.forceUp = tag(clip(C, retime({
      dur: 4.4, once: true, arms: [[[0, side], [.76, side], [.95, 'home', [.04, 0, .02]], [1, 'home']], [[0, 'table'], [.52, 'table'], [.76, 'home', [.03, .03, -.02]], [1, 'home']]],
      pel: [[0, ...prop], [.10, -.034, -.070, -.062, .42, -.06, .010], [.27, -.034, -.032, -.050, .23, -.04, .010], [.37, -.036, -.044, -.054, .29, -.04, .012], [.46, -.034, -.048, -.054, .30, -.04, .012], [.66, -.020, -.008, -.008, .05, 0, .006], [.82, -.006, 0, .004, -.02, 0, 0], [1, ...NONE]],
      tor: [[0, ...hung], [.11, .19, .06, -.09, .17, .04, -.05], [.28, .11, .04, -.10, .08, .02, -.05], [.40, .15, .05, -.11, .12, .03, -.06], [.48, .15, .05, -.10, .12, .03, -.05], [.70, .03, .01, -.04, .02, 0, -.02], [.86, -.02, 0, 0, -.03, 0, 0], [1, ...NONE]],
      gaze: [[0, ...floor], [.10, .03, .72, -.06], [.27, 0, .24, -.02], [.38, 0, .44, -.08], [.47, 0, .40, -.07], [.64, 0, .02, -.02], [.84, 0, -.03, 0], [1, 0, 0, 0]], eyes: [[0, .03, .62], [.13, 0, .40], [.26, 0, .04], [.38, 0, .40], [.48, 0, .05], [1, 0, 0]], face: [[0, ...pain], [.24, -.0024, -.14, .010], [.40, -.0024, .10, .016], [.60, -.0022, -.16, .008], [.84, -.0004, -.02, 0], [1, 0, 0, 0]], shrug: (ph) => .035 * bell(ph - .24, .08) + .045 * bell(ph - .58, .08), blink: [.07, .375, .41, .72],
    }, forceUpT), 25), { starts: 'propTable', hand: [-.205, SPACE.table, .45] });

    // 3. THE CASE. Both hands under it, the belly helps, the back leans away from it, the feet stay close to the ground.
    const under = { sp: 'r', p: [.165, .080, .288], f: [-.10, .03, 1], n: [-.12, 1, -.02], pole: [.7, -.4, -1], c: [.12, .16, .10], lift: -.03 }, load = { size: [.44, .26, .20], carry: [0, 1.165, .405], fromHands: [0, .150, .075], table: [0, SPACE.table + .13, .47] };
    out.carry = { ...gait(K, variant(C, { post: [-.050, -.020, .10], stand: { ...C.S.stand, h: .966 }, breath: 1.22 }, { stride: 1.00, T: 1.22, track: .150, toeOut: .30, lift: .036, push: .48, strike: .18, roll: .072, shift: .030, yaw: .045, chest: .030, arm: 0, sling: 0, lean: -.02 }), {
      arms: [[[0, under]], [[0, under]]], wind: 1.5, ride: (ph) => [0, -.007 * (1 - Math.cos(TAU * (ph * 2 - .12))), .020, -.040, 0, 0], gaze: [[0, .05, .04, -.03], [.5, -.05, .04, .03], [1, .05, .04, -.03]], face: [[0, -.0014, -.08, 0], [1, -.0014, -.08, 0]],
    }, {}, 26), hand: [-.17, 1.01, .33], load };
    // Knees, back, and over the edge with it. The last hand's breadth it falls by itself; without the weight he comes up faster than he meant to.
    const blow = snap(2.2, 30, .453), free = snap(2.2, 30, .415), held = [0, -.020, .035, -.055, 0, 0], back = [-.080, 0, 0, -.070, 0, 0], high = { ...under, p: [.165, .125, .300] }, lower = { sp: 'w', scale: false, p: [.175, .870, .360], f: [-.10, -.08, 1], n: [-.14, 1, .06], pole: [1, -.2, -.6], c: [.10, .14, .10], fwd: .08 }, clear = { ...lower, p: [.300, .905, .330], f: [.06, .06, 1], n: [-.80, .60, 0], c: [.05, .08, .05] };
    out.drop = tag(clip(C, {
      dur: 2.2, once: true, arms: [[[0, under], [.15, under], [.27, high], [.405, lower], [.465, clear], [.52, clear], [.82, 'home', [.04, .02, .02]], [1, 'home']], [[0, under], [.15, under], [.27, high], [.400, lower], [.460, clear], [.51, clear], [.78, 'home', [.04, .02, .02]], [1, 'home']]],
      pel: [[0, ...held], [.15, 0, -.058, .020, -.080, 0, 0], [.27, 0, -.014, .010, -.030, 0, 0], [.42, 0, -.056, -.070, .34, .02, 0], [.53, 0, -.020, -.046, .18, .01, 0], [.70, .006, -.002, -.016, -.03, 0, 0], [1, ...NONE]], tor: [[0, ...back], [.15, -.05, 0, 0, -.05, 0, 0], [.28, -.09, 0, 0, -.08, 0, 0], [.43, .14, .02, 0, .15, .02, 0], [.56, .03, 0, 0, .02, 0, 0], [.72, -.03, 0, 0, -.05, 0, 0], [1, ...NONE]],
      gaze: [[0, 0, .04, 0], [.10, 0, .18, 0], [.30, 0, .42, 0], [.46, 0, .52, .02], [.60, 0, .34, 0], [.80, 0, -.02, 0], [1, 0, 0, 0]], eyes: [[0, 0, .10], [.08, 0, .46], [.52, 0, .54], [.66, 0, 0], [1, 0, 0]], shrug: (ph) => .040 * bell(ph - .27, .06) + .050 * bell(ph - .53, .06), face: [[0, -.0014, -.08, 0], [.30, -.0022, -.14, .008], [.56, -.0006, 0, .012], [1, 0, 0, 0]], blink: [blow + .01, .68],
    }, 30), { starts: 'carry', hit: blow, free, hand: [-.175, .895, .44], load });
    // One shoulder, then the other, up and back and down; the neck gives way to each.
    const rise = { ...P.loose, lift: .20, fwd: .12 }, behind = { ...P.loose, lift: .11, fwd: -.20, c: [.62, .72, .4] }, heavyArm = { ...P.loose, lift: -.03, fwd: -.05 };
    const rollShouldersT = beat([[0, 0], [.23, .12], [2.47, 1.95], [3.27, 2.50], [3.8, 2.9]]);
    out.rollShoulders = tag(clip(C, retime({
      dur: 3.8, once: true, arms: [[[0, 'home'], [.26, 'home'], [.38, rise], [.51, behind], [.65, heavyArm], [.86, 'home'], [1, 'home']], [[0, 'home'], [.06, 'home'], [.18, rise], [.31, behind], [.45, heavyArm], [.70, 'home'], [1, 'home']]],
      pel: [[0, ...NONE], [.26, -.022, -.002, 0, 0, -.03, -.016], [.52, .022, -.002, 0, 0, .03, .016], [.80, .004, 0, 0, 0, 0, 0], [1, ...NONE]], tor: [[0, ...NONE], [.24, -.01, -.03, .04, -.03, -.04, .05], [.44, -.02, .03, -.04, -.04, .05, -.05], [.62, -.02, 0, 0, -.05, 0, 0], [.84, .01, 0, 0, .01, 0, 0], [1, ...NONE]],
      gaze: [[0, 0, 0, 0], [.18, .06, .04, -.20], [.31, .08, .03, -.28], [.48, -.08, .05, .26], [.60, -.08, .02, .28], [.76, 0, -.03, 0], [1, 0, 0, 0]], eyes: [[0, 0, 0], [.20, .04, .04], [.55, -.04, .04], [.70, 0, 0], [1, 0, 0]], blink: [.24, ...shut(1.9, 2.2, 3.8), .80],
    }, rollShouldersT), 22), {});

    // 4. ALL THOSE STAIRS. Hands on the thighs, arms locked, the back going up and down.
    const bowed = [0, -.075, -.145, .55, 0, 0], hump = [.24, 0, 0, .20, 0, 0], floorLook = [0, .86, 0], onThigh = { sp: 'w', scale: false, p: [.155, .717, .075], f: [-.26, -.80, .55], n: [-.08, -.52, -.85], pole: [1, .1, -.35], c: [.22, .28, .20], touch: 1, lift: .06, hug: true };
    const spent = [.0008, .08, .030], puffed = variant(C, { breath: 1.7 }), gasp = (n) => (ph) => .030 * Math.sin(TAU * ph * n);
    out.winded = tag(clip(puffed, {
      dur: 5.1, wind: 3.0, arms: [[[0, onThigh]], [[0, onThigh]]], shrug: gasp(3), pel: [[0, ...bowed], [.46, .012, -.078, -.142, .56, 0, .010], [1, ...bowed]], tor: [[0, ...hump], [.50, .25, .02, 0, .23, .02, 0], [1, ...hump]],
      gaze: [[0, ...floorLook], [.28, .06, .92, .03], [.54, -.03, .60, 0], [.68, -.03, .62, 0], [1, ...floorLook]], face: [[0, ...spent], [.35, .0004, .06, .050], [.70, .0010, .08, .034], [1, ...spent]], blink: [.20, .52, .80],
    }, 16), { starts: 'winded', ends: 'winded', hand: [-.15, .66, .11] });
    // One finger, and not even his head with it at first. The finger goes up and down with the lungs.
    const finger = { sp: 'h', p: [.095, -.105, .390], f: [-.04, 1, .10], n: [-.12, -.10, 1], pole: [.65, -1, -.10], c: [.02, 1.35, .95], fwd: .06 };
    const oneMomentT = beat([[0, 0], [.17, .08], [.92, .75], [2.24, 1.65], [3.06, 2.40], [3.4, 2.7]]);
    out.oneMoment = tag(clip(puffed, retime({
      dur: 3.4, once: true, wind: 3.0, shrug: gasp(2), arms: [[[0, onThigh]], [[0, onThigh], [.05, onThigh], [.27, finger, [.06, .02, .05]], [.66, finger], [.90, onThigh, [.05, .02, .06]], [1, onThigh]]], live: [(ph) => { const w = ss(.22, .30, ph) * ss(.72, .64, ph); return [0, 0, 0, 0, .014 * w * Math.sin(TAU * ph * 2), 0]; }, null],
      pel: [[0, ...bowed], [.24, .026, -.078, -.142, .53, .03, .012], [.66, .026, -.078, -.142, .53, .03, .012], [1, ...bowed]], tor: [[0, ...hump], [.28, .22, -.05, 0, .18, -.06, 0], [.64, .22, -.05, 0, .19, -.06, 0], [1, ...hump]],
      gaze: [[0, ...floorLook], [.22, 0, .84, 0], [.42, -.03, .36, .05], [.60, -.03, .38, .05], [.82, 0, .82, 0], [1, ...floorLook]], eyes: [[0, 0, .86], [.24, 0, .80], [.33, 0, .06], [.60, 0, .04], [.70, 0, .80], [1, 0, .86]], face: [[0, ...spent], [.40, .0016, .06, .020], [.80, ...spent], [1, ...spent]], blink: [.12, .30, .69],
    }, oneMomentT), 25), { starts: 'winded', ends: 'winded', hit: oneMomentT.ph(.27), hand: [-.35, 1.24, .62] });
    // Pushes himself up along his own legs; the hand goes from the brow down into the beard and throws it off. Nearly himself.
    const overBrow = { sp: 'c', p: [-sx + .095, up(-.010), .188], f: [-.52, .83, -.18], n: [-.18, -.10, -1], pole: [.60, -1, .10], c: [.14, .18, .25], lift: .08, hug: true }, overBeard = { ...overBrow, p: [-sx + .080, up(-.135), .182], f: [-.46, .86, -.20], c: [.42, .48, .35], lift: .04 }, flung = { ...P.loose, p: [P.loose.p[0] + .045, P.loose.p[1] + .110, P.loose.p[2] + .070], c: [.06, .10, .10] };
    const wipeFaceT = beat([[0, 0], [.50, .30], [1.50, 1.10], [1.76, 1.25], [2.64, 1.95], [3.26, 2.45], [4.4, 3.3]]);
    out.wipeFace = tag(clip(puffed, retime({
      dur: 4.4, once: true, wind: 2.0, arms: [[[0, onThigh], [.25, onThigh], [.50, 'home', [.05, .02, .02]], [1, 'home']], [[0, onThigh], [.12, onThigh], [.34, overBrow, [.06, .02, .07]], [.40, overBrow], [.60, overBeard], [.74, flung, [.05, 0, .07]], [.92, 'home'], [1, 'home']]],
      pel: [[0, ...bowed], [.09, 0, -.088, -.145, .58, 0, 0], [.40, 0, -.014, -.024, .10, 0, 0], [.58, -.010, 0, 0, -.04, 0, -.006], [.78, -.006, 0, 0, .01, 0, 0], [1, ...NONE]], tor: [[0, ...hump], [.10, .26, 0, 0, .23, 0, 0], [.42, .07, -.02, 0, .07, -.03, 0], [.62, -.02, 0, 0, -.05, 0, 0], [.80, .02, 0, 0, .02, 0, 0], [1, ...NONE]],
      gaze: [[0, ...floorLook], [.12, 0, .84, 0], [.34, 0, .26, 0], [.44, .03, .06, .03], [.60, -.03, -.08, -.02], [.72, .02, .06, 0], [.88, 0, 0, 0], [1, 0, 0, 0]], face: [[0, ...spent], [.40, -.0010, 0, .010], [.68, .0006, .04, .040], [.88, 0, 0, 0], [1, 0, 0, 0]], blink: [.07, ...shut(1.55, 2.45, 4.4), .82], shrug: (ph) => .040 * bell(ph - .20, .09) - .015 * bell(ph - .72, .07) + .020 * tug(ph, .50, .06),
    }, wipeFaceT), 25), { starts: 'winded' });
    return out;
  },
};
