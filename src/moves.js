// MORE LIFE. Movements that came later than people.js, told in the same language (see told() there): a cup to hold and drink from, a stick to lean on, a map, a sandwich, a bottle,
// music in the ears, stiff necks, windy hair, pockets without keys. people.js hands over its tools, so nothing is imported here and nothing can go round in a circle.
//   HELD   clip -> [thing in the right hand, from phase, to phase]. The things themselves are in play.js (Street.items), who carries what is decided in paths.js.
//   moves(K)   -> { list: rows for the table MORE, walks(G): rows for errands(), moods(G): walks with starts, stops and glances of their own, keep: hands that never let go }

const all = (kind, names) => Object.fromEntries(names.map((n) => [n, [kind, 0, 1]]));
const family = (m) => ['walk' + m, 'walk' + m + 'L', 'walk' + m + 'R', 'startWalk' + m, 'stopWalk' + m];
/** What is in the right hand during a clip, and between which phases it is there to be seen: outside them the hand is in a pocket. */
export const HELD = {
  ...all('cup', ['cupStand', 'cupSip', 'cupWarm', 'cupTalk', ...family('Cup')]), ...all('cane', ['caneStand', 'caneTalk', 'caneRest', ...family('Cane')]),
  readMap: ['map', .125, .875], eatSnack: ['snack', .115, .885], drink: ['bottle', .15, .86],
};
/** The thing somebody holds in a frame of the crowd, or null. */
export function heldIn(o) { const two = o.clip2 && o.mix > .5, h = HELD[two ? o.clip2 : o.clip]; if (!h) return null; const p = two ? o.phase2 : o.phase; return h[2] - h[1] >= 1 || (p >= h[1] && p <= h[2]) ? h[0] : null; }

/** A walking stick: from the handle to the ferrule, and how far before the middle of the fist the shaft stands. Metres. */
export const CANE = .79, NECK = .052;

export function moves(K) {
  const { told, spell, off, again, wobble, swell, ss, lerp, onFace, touch, fingers, lids, reach, HIP, POCKET, OPEN, CUPPED, FRAME, HIGH } = K, TAU = Math.PI * 2;

  // ───── a paper cup ─────
  // The hand is a ring with the thumb on top: F = fingers, N = palm, and the cup stands across them.
  const CUP = [[.170, .335, .215], [-.30, .14, 1], [-1, 0, -.30], 'mug', [.60, -1, -.35]], CUPS = [[.095, .315, .215], [-.34, .20, 1], [-1, 0, -.34], 'mug', [.75, -1, -.30]], ROUND = [[.074, .325, .220], [-.40, .16, 1], [-1, 0, -.40], 'mug', [.75, -1, -.30]];
  const lip = (D, tilt) => onFace(D, [.030, .012 - .016 * tilt, .150 + .006 * tilt], [-.24, .50 + .22 * tilt, .82 - .20 * tilt], [-1, 0, -.29], .085, 'mug', [.80, -1, .10]);
  const cupStand = told((D) => ({
    over: [[0, 0], [1.2, 0], [2.6, .9], [5.8, .9], [7.4, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [2.6, .01, .03, 0, .02, .04, 0], [5.8, 0, -.03, 0, .01, -.03, 0], [7.8, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [1.1, .55, -.04], [3.2, -.10, .30], [4.3, -.62, -.02], [6.4, 0, 0]],
    r: [[0, 1, ...CUP], [3.0, 1, ...CUP], [3.7, 1, ...off(CUP, -.02, -.035, .015)], [4.6, 1, ...off(CUP, -.02, -.030, .015)], [5.8, 1, ...CUP]], l: spell(.8, 1.9, 5.9, 7.2, D.her ? CUPPED : POCKET), blink: [1.15, 3.25, 4.35, 6.5],
  }));
  const cupSip = told((D) => ({
    over: [[0, 0], [3.6, 0], [4.6, .5], [5.4, .5], [6.4, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.6, -.01, 0, 0, -.03, 0, 0], [2.7, -.02, 0, 0, -.05, 0, 0], [3.9, .01, 0, 0, .02, 0, 0], [5.6, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.7, 0, .16], [1.7, 0, -.02], [3.4, .42, -.02], [5.3, 0, 0]],
    r: [[0, 1, ...CUP], [.6, 1, ...CUP], [1.6, 1, ...lip(D, 0)], [1.95, 1, ...lip(D, 0)], [2.45, 1, ...lip(D, 1)], [2.85, 1, ...lip(D, 1)], [4.1, 1, ...CUP]], also(P, t, D) { lids(P, D, .35 * swell(1.7, 2.1, 2.8, 3.2)(t)); }, blink: [.75, 3.45, 5.4],
  }));
  const cupWarm = told((D) => { const near = off(CUPS, 0, -.105, -.022), round = off(ROUND, 0, -.105, -.022); return { // both hands round it, the shoulders up, a breath over the rim
    over: [[0, 0], [1.2, 0], [2.4, .5], [5.4, .5], [6.8, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.6, .03, 0, 0, .06, 0, 0], [5.4, .03, 0, 0, .06, 0, 0], [7.0, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.9, 0, .26], [3.7, .45, .02], [5.2, 0, .10], [6.2, 0, 0]],
    r: [[0, 1, ...CUP], [.3, 1, ...CUP], [1.3, 1, ...CUPS], [1.9, 1, ...near], [3.3, 1, ...near], [4.2, 1, ...CUPS], [5.6, 1, ...CUPS], [6.7, 1, ...CUP]], l: [[.3, 0, ...ROUND], [1.3, 1, ...ROUND], [1.9, 1, ...round], [3.3, 1, ...round], [4.2, 1, ...ROUND], [5.6, 1, ...ROUND], [6.8, 0, ...ROUND]],
    also(P, t) { const u = .014 * swell(.8, 1.7, 5.2, 6.4)(t); P.move('lUpperArm', 0, u, 0); P.move('rUpperArm', 0, u, 0); }, blink: [.95, 2.6, 3.75, 5.3],
  }; });
  const cupTalk = told((D) => ({
    over: [[0, 0], [2.8, 0], [4.0, .8], [5.4, .8], [6.8, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.9, .03, .03, 0, .03, .05, 0], [2.9, .01, -.02, 0, .01, -.05, 0], [5.0, .02, .02, 0, .02, .04, 0], [6.6, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [2.3, -.40, -.10], [3.2, 0, 0], [4.9, .22, .12], [5.6, 0, 0]],
    r: [[0, 1, ...CUP], [3.2, 1, ...CUP], [3.7, 1, ...off(CUP, .03, -.03, .03)], [4.4, 1, ...off(CUP, .03, -.02, .03)], [5.4, 1, ...CUP]],
    l: [[.2, 0, ...OPEN], [.9, 1, ...OPEN], [1.25, 1, ...off(OPEN, .03, .035, .030)], [1.6, 1, ...OPEN], [2.4, 1, ...off(OPEN, .10, -.040, -.010, 'spread')], [3.2, 1, ...off(OPEN, .09, -.030, -.010, 'spread')], [3.9, 1, ...off(OPEN, .01, .02, .02)], [4.7, 1, ...off(OPEN, .04, .04, .03)], [5.8, 0, ...OPEN]],
    also(P, t) { const n = .05 * (Math.max(0, wobble(t, 1.3, .8, 1.0, 1.8, 2.1)) + Math.max(0, wobble(t, 1.2, 3.6, 3.9, 5.0, 5.4))); P.rot('head', n, 0, 0); P.rot('neck', n * .5, 0, 0); }, blink: [.8, 2.35, 3.3, 5.0, 6.3],
  }));

  // ───── a walking stick ─────
  /** The fist over the handle, thumb forward, wherever the tip is: tz and hz = tip and hand before the ankles, metres of the room; the hand as high as the stick is long. s = 1 brings it before the middle of the body. */
  const stick = (P, D, tz, hz, lift, s = 0) => {
    const a = Math.asin(Math.max(-.7, Math.min(.7, (hz + NECK - tz) / CANE))), S = Math.sin(a), C = Math.cos(a), x = lerp(.262, .030, s), y = lift + .010 + CANE * C + NECK * S;
    touch(P, -1, [x + .020, y + .018 * C, hz + .018 * S], [0, -C, -S], [-1, 0, 0], [.80, .10, -1], 1, 'room'); fingers(P, -1, 'mug', 1); return y;
  };
  /** It goes with the left foot: down with the heel, left behind, lifted and brought forward again. w = angle of the walk, k = how much of a walk it is. */
  const caneKeep = (P, D, w, k, G) => {
    const u = ((w / TAU) % 1 + 1) % 1, on = .62, back = u < on ? 0 : (u - on) / (1 - on), z = u < on ? G.reach - G.stride * u : lerp(G.reach - G.stride * on, G.reach, ss(0, 1, back)); stick(P, D, .20 + (z * .62 + .02) * k, .20 + .045 * Math.cos(w) * k, .055 * k * Math.sin(Math.PI * back) ** 2);
  };
  const cupKeep = (P, D, w, k) => { const b = .005 * Math.cos(2 * w - .8) * k; reach(P, D, -1, [CUP[0][0], CUP[0][1] + b, CUP[0][2] + .010 * Math.sin(w) * k], CUP[4], CUP[1], CUP[2]); fingers(P, -1, 'mug', 1); };
  const lean = (s) => (P, t, D) => stick(P, D, .20 + .08 * s(t), .20 + .06 * s(t), 0, s(t)), none = () => 0;
  const caneStand = told(() => ({
    keep: lean(none), over: [[0, .1], [1.4, .1], [2.8, .8], [6.0, .8], [7.6, .1]], body: [[0, .05, 0, 0, .05, 0, 0], [3, .06, 0, 0, .06, .03, 0], [6, .05, 0, 0, .05, -.03, 0], [8.4, .05, 0, 0, .05, 0, 0]], see: [[0, 0, 0], [1.4, .60, -.02], [3.8, -.30, .05], [5.2, -.65, -.08], [7.0, 0, 0]], blink: [1.45, 3.9, 5.3, 7.1],
  }));
  const caneTalk = told(() => ({
    keep: lean(none), body: [[0, .05, 0, 0, .05, 0, 0], [1.2, .07, .03, 0, .07, .04, 0], [4.0, .05, -.02, 0, .04, -.03, 0], [6.8, .05, 0, 0, .05, 0, 0]], see: [[0, 0, 0], [2.4, .40, -.12], [3.3, 0, 0], [5.0, -.2, .1], [5.8, 0, 0]],
    l: [[.3, 0, ...OPEN], [1.1, 1, ...OPEN], [1.6, 1, ...off(OPEN, .02, .04, .03)], [2.1, 1, ...OPEN], [3.0, 1, ...off(OPEN, .07, -.03, -.01, 'spread')], [4.1, 1, ...off(OPEN, .02, .02, .02)], [4.7, 1, ...off(OPEN, .05, .05, .02)], [6.0, 0, ...OPEN]], also(P, t) { const n = .05 * Math.max(0, wobble(t, 1.0, 1.0, 1.4, 4.6, 5.2)); P.rot('head', n, 0, 0); }, blink: [.9, 2.45, 3.4, 5.1],
  }));
  const front = swell(.8, 2.0, 7.2, 8.4), caneRest = told((D) => ({ // the stick before both feet, one hand over the other
    keep: lean(front), over: [[0, .1], [.8, .1], [2.2, .5], [7.0, .5], [8.4, .1]], body: [[0, .05, 0, 0, .05, 0, 0], [2.2, .08, 0, 0, .07, 0, 0], [7.0, .08, 0, 0, .07, 0, 0], [8.8, .05, 0, 0, .05, 0, 0]], see: [[0, 0, 0], [2.4, .45, -.06], [4.4, -.05, -.22], [6.0, -.45, .02], [7.8, 0, 0]], blink: [1.2, 2.5, 4.5, 6.1, 8.0],
    also(P, t) { const k = ss(1.7, 2.5, t) * ss(7.3, 6.5, t); if (k > 0) { touch(P, 1, [.030, CANE + .030, .275], [-.12, -.62, .78], [-1, .05, -.10], [.80, -.10, -1], k, 'room'); fingers(P, 1, 'mug', k); } }, busyL: (t) => ss(1.7, 2.5, t) * ss(7.3, 6.5, t),
  }));

  // ───── out of the pocket, and back into it ─────
  const PAGE = { r: [[.150, .275, .270], [-.10, 1, .12], [0, .12, -1], 'pinch', [1, -.8, -.10]], l: [[.150, .275, .270], [-.10, 1, .12], [0, .12, -1], 'pinch', [1, -.8, -.10]] };
  const readMap = told({ // unfolded, held against the street, still not the same, folded away
    over: [[0, 0], [2.6, 0], [4.0, .8], [6.6, .8], [8.4, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [3.2, 0, 0, 0, 0, .10, 0], [6.2, 0, 0, 0, 0, -.14, 0], [8.4, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [2.0, .04, 0, 0, .05, 0, 0], [8.0, .04, 0, 0, .05, 0, 0], [9.6, 0, 0, 0, 0, 0, 0]],
    see: [[0, 0, 0], [.5, -.25, .35], [1.9, 0, .42], [3.6, .75, -.10], [4.9, .05, .40], [6.2, -.80, -.12], [7.2, 0, .40], [8.8, 0, 0]], r: [[.2, 0, ...POCKET], [.9, 1, ...POCKET], [1.25, 1, ...POCKET], [2.2, 1, ...PAGE.r], [7.8, 1, ...PAGE.r], [8.8, 1, ...POCKET], [9.7, 0, ...POCKET]],
    l: [[1.2, 0, ...PAGE.l], [2.2, 1, ...PAGE.l], [7.7, 1, ...PAGE.l], [8.7, 0, ...PAGE.l]], blink: [.55, 1.95, 3.65, 4.95, 6.3, 7.3, 8.85],
  });
  const SNACK = [[.165, .300, .235], [-.25, .45, .85], [-.95, 0, -.30], 'mug', [.60, -1, -.30]];
  const eatSnack = told((D) => { const bite = onFace(D, [.032, .012, .150], [-.20, .66, .70], [-1, 0, -.20], .085, 'mug', [.80, -1, .10]); return {
    over: [[0, 0], [2.8, 0], [4.0, .8], [6.2, .8], [7.6, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [2.0, .04, 0, 0, .05, 0, 0], [6.4, .03, 0, 0, .04, 0, 0], [8.2, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.4, -.2, .32], [1.8, 0, .10], [3.0, .55, 0], [4.4, 0, .12], [5.6, -.50, 0], [7.2, 0, 0]],
    r: [[.2, 0, ...POCKET], [.8, 1, ...POCKET], [1.1, 1, ...POCKET], [2.0, 1, ...bite], [2.45, 1, ...bite], [3.2, 1, ...SNACK], [4.1, 1, ...SNACK], [4.8, 1, ...bite], [5.2, 1, ...bite], [6.0, 1, ...SNACK], [7.1, 1, ...SNACK], [8.0, 1, ...POCKET], [8.8, 0, ...POCKET]],
    l: spell(2.7, 3.6, 6.6, 7.8, D.her ? HIP : POCKET), also(P, t) { const c = .022 * (wobble(t, 1.9, 2.6, 2.9, 4.2, 4.6) + wobble(t, 1.9, 5.3, 5.6, 7.4, 7.9)); P.rot('head', c, 0, c * .4); }, blink: [.5, 1.9, 3.1, 4.5, 5.7, 7.3],
  }; });
  const drink = told((D) => { const HOLD = [[.105, .270, .235], [-.30, .30, .95], [-1, 0, -.30], 'mug', [.70, -1, -.30]], CAP = [[.060, .190, .250], [-.70, -.25, .60], [-.20, -.95, -.10], 'pinch', [1, -.45, -.15]], up = onFace(D, [.030, .010, .165], [-.24, .86, .48], [-1, 0, -.26], .085, 'mug', [.90, -.90, .20]); return {
    body: [[0, 0, 0, 0, 0, 0, 0], [1.6, .03, 0, 0, .03, 0, 0], [2.9, -.03, 0, 0, -.08, 0, 0], [3.8, -.03, 0, 0, -.08, 0, 0], [5.0, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.4, -.2, .32], [1.4, 0, .28], [2.5, 0, -.20], [3.9, .30, .04], [5.0, 0, 0]],
    r: [[.2, 0, ...POCKET], [.75, 1, ...POCKET], [.95, 1, ...POCKET], [1.6, 1, ...HOLD], [2.1, 1, ...HOLD], [2.8, 1, ...up], [3.7, 1, ...up], [4.35, 1, ...off(HOLD, .05, .02, 0)], [4.9, 1, ...POCKET], [5.5, 0, ...POCKET]], l: spell(1.0, 1.6, 2.1, 2.9, CAP), also(P, t, D) { lids(P, D, .5 * swell(2.5, 2.9, 3.6, 4.0)(t)); }, blink: [.5, 1.6, 4.2],
  }; });

  // ───── small things, once ─────
  const neckRoll = told((D) => { const nape = onFace(D, [.030, .085, -.105], [-.80, .30, -.45], [-.45, 0, .90], .120, 'soft', [1, .10, .45]); return {
    body: [[0, 0, 0, 0, 0, 0, 0], [1.2, -.03, 0, 0, -.05, 0, 0], [3.2, -.03, 0, 0, -.05, 0, 0], [4.3, 0, 0, 0, 0, 0, 0]], r: spell(.2, 1.0, 2.9, 3.9, nape),
    also(P, t, D) { const k = swell(.7, 1.3, 3.0, 3.6)(t), a = TAU * ss(.9, 3.4, t); P.rot('neck', .16 * k * Math.cos(a), 0, .10 * k * Math.sin(a)); P.rot('head', .20 * k * Math.cos(a), 0, .16 * k * Math.sin(a)); lids(P, D, .75 * swell(.9, 1.4, 2.8, 3.3)(t)); }, blink: [.6, 3.6],
  }; });
  const fixHair = told((D) => { // he once through it from the brow back; she behind both ears
    const brow = onFace(D, [.020, .222, .072], [-.40, .72, -.55], [-.20, -.62, -.75], .130, 'spread', [1, -.40, .30]), crown = onFace(D, [.028, .262, -.030], [-.30, .10, -.95], [-.15, -1, 0], .130, 'spread', [1, -.05, .35]), ear = onFace(D, [.088, .120, .030], [-.10, .82, -.55], [-1, 0, -.12], .150, 'soft', [1, -.60, .10]), behind = onFace(D, [.092, .070, -.030], [-.15, .55, -.82], [-1, 0, -.10], .150, 'soft', [1, -.40, .20]);
    const tuck = (lag) => [[.1 + lag, 0, ...ear], [.8 + lag, 1, ...ear], [1.5 + lag, 1, ...behind], [1.8 + lag, 1, ...behind], [2.7 + lag, 0, ...behind]];
    return { body: [[0, 0, 0, 0, 0, 0, 0], [.9, 0, 0, .02, -.03, .03, .03], [1.9, 0, 0, .02, -.03, .03, .03], [3.0, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.3, .15, .16], [2.1, 0, 0]], r: D.her ? tuck(.18) : [[.1, 0, ...brow], [.8, 1, ...brow], [1.7, 1, ...crown], [2.8, 0, ...crown]], l: D.her ? tuck(0) : null, also(P, t) { P.rot('head', .05 * swell(.5, .9, 1.4, 2.0)(t), 0, -.06 * swell(.5, .9, 1.7, 2.4)(t)); }, blink: [.5, 2.0] };
  });
  const LAPEL = [[.110, .200, .205], [-.45, .80, .05], [0, 0, -1], 'pinch', [.90, -1, -.10]];
  const fixCoat = told({ // a tug at both fronts, the shoulders settle into it
    body: [[0, 0, 0, 0, 0, 0, 0], [.9, .02, 0, 0, .04, 0, 0], [1.5, -.03, 0, 0, -.08, 0, 0], [2.2, -.02, 0, 0, -.04, 0, 0], [3.3, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.2, 0, .40], [1.5, .1, -.05], [2.4, 0, 0]], l: [[.1, 0, ...LAPEL], [.8, 1, ...LAPEL], [1.3, 1, ...off(LAPEL, .010, .075, .015)], [1.7, 1, ...off(LAPEL, .010, .075, .015)], [2.7, 0, ...off(LAPEL, .02, .15, .02)]], r: [[.14, 0, ...LAPEL], [.85, 1, ...LAPEL], [1.35, 1, ...off(LAPEL, .010, .070, .015)], [1.7, 1, ...off(LAPEL, .010, .070, .015)], [2.7, 0, ...off(LAPEL, .02, .15, .02)]],
    also(P, t) { const u = .022 * swell(1.0, 1.4, 1.6, 2.1)(t); P.move('lUpperArm', 0, u, 0); P.move('rUpperArm', 0, u * .8, 0); P.rot('head', 0, .10 * wobble(t, 1.0, 1.3, 1.5, 2.0, 2.4), 0); }, blink: [.25, 1.55, 2.5],
  });
  const patPockets = told(() => { // hips, chest, hips again: there they are
    const H = [[.215, .420, .075], [-.35, -.85, .30], [-.80, .10, -.60], 'straight', [1, .05, -.70]], C = [[.060, .260, .205], [-.80, .45, -.10], [0, 0, -1], 'straight', [.90, -.80, -.10]], pat = (t, n, p) => again(t, t + n * .36, n, (s, k) => [s, 1, ...off(p, .030 * (1 - k) * (p === H ? 1 : 0), 0, .030 * (1 - k))]);
    const way = (lag) => [[.05 + lag, 0, ...H], ...pat(.55 + lag, 1, H), ...pat(1.35 + lag, 1, C), ...pat(2.25 + lag, 1, H), [3.0 + lag, 1, ...H], [3.7 + lag, 0, ...H]];
    return { hip: [[0, 0, 0, 0, 0, 0, 0], [.8, 0, .012, 0, 0, 0, 0], [2.8, 0, .012, 0, 0, 0, 0], [3.8, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.7, .05, 0, 0, .05, 0, 0], [1.6, .02, 0, 0, .06, 0, 0], [2.6, .05, 0, -.03, .05, 0, -.03], [3.9, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.1, .10, -.10], [.7, .25, .42], [1.4, 0, .36], [2.2, -.28, .42], [3.0, 0, 0]], l: way(0), r: way(.10), blink: [.15, 1.45, 3.05] };
  });
  const tipHat = told((D) => { const brim = onFace(D, [.004, .172, .172], [-.55, .80, -.12], [-.10, -.10, -1], .165, 'pinch', [.90, -.90, .10]); return {
    body: [[0, 0, 0, 0, 0, 0, 0], [.9, .03, 0, 0, .04, 0, 0], [1.4, .03, 0, 0, .04, 0, 0], [2.4, 0, 0, 0, 0, 0, 0]], r: spell(.1, .7, 1.4, 2.3, brim), also(P, t) { const n = .16 * swell(.75, 1.05, 1.2, 1.7)(t); P.rot('neck', n * .4, 0, 0); P.rot('head', n, 0, 0); }, blink: [1.0, 2.1],
  }; });
  const fixGlasses = told((D) => ({
    body: [[0, 0, 0, 0, 0, 0, 0], [.8, .01, 0, 0, .03, 0, 0], [1.4, .01, 0, 0, .03, 0, 0], [2.3, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.2, 0, .12], [1.3, 0, 0]], r: [[.1, 0, ...onFace(D, [-.030, .104, .124], [-.42, .86, -.18], [-.35, -.05, -.95], .165, 'point', [.80, -1, .05])], [.75, 1, ...onFace(D, [-.030, .104, .124], [-.42, .86, -.18], [-.35, -.05, -.95], .165, 'point', [.80, -1, .05])], [1.05, 1, ...onFace(D, [-.030, .120, .120], [-.42, .86, -.18], [-.35, -.05, -.95], .165, 'point', [.80, -1, .05])], [1.25, 1, ...onFace(D, [-.030, .120, .120], [-.42, .86, -.18], [-.35, -.05, -.95], .165, 'point', [.80, -1, .05])], [2.1, 0, ...OPEN]], blink: [1.05, 1.9],
  }));
  const waveBig = told({ // over here: both arms, up on the toes
    hip: [[0, 0, 0, 0, 0, 0, 0], [.5, 0, .03, 0, 0, 0, 0], ...again(.9, 2.5, 3, (t, k) => [t, 0, -.004 - .016 * k, .012, 0, 0, 0]), [3.3, 0, 0, 0, 0, 0, 0]], lf: [[0, 0, 0, 0, 0, 0], [.5, 0, 0, 0, 0, 0], ...again(.9, 2.5, 3, (t, k) => [t, 0, 0, 0, .06 + .16 * k, 0]), [3.0, 0, 0, 0, 0, 0]], rf: [[0, 0, 0, 0, 0, 0], [.5, 0, 0, 0, 0, 0], ...again(.9, 2.5, 3, (t, k) => [t, 0, 0, 0, .06 + .16 * k, 0]), [3.0, 0, 0, 0, 0, 0]],
    body: [[0, 0, 0, 0, 0, 0, 0], [.8, -.03, 0, 0, -.06, 0, 0], [2.5, -.03, 0, 0, -.06, 0, 0], [3.4, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.1, 0, -.06], [2.6, 0, 0]], l: [[.1, 0, ...HIGH], [.8, 1, ...off(HIGH, .10, .06, 0, 'spread')], ...again(.9, 2.5, 3, (t, k) => [t, 1, ...off(HIGH, k ? -.02 : .17, k ? -.01 : .08, 0, 'spread')]), [3.3, 0, ...off(HIGH, .15, .20, 0)]], r: [[.1, 0, ...HIGH], [.8, 1, ...off(HIGH, .10, .06, 0, 'spread')], ...again(.9, 2.5, 3, (t, k) => [t, 1, ...off(HIGH, k ? -.02 : .17, k ? -.01 : .08, .03, 'spread')]), [3.3, 0, ...off(HIGH, .15, .20, 0)]], blink: [.3, 2.7],
  });
  const blowKiss = told((D) => { const lips = onFace(D, [.002, .046, .112], [-.66, .72, .06], [0, .05, -1], .156, 'straight', [1, -.8, .1]), gone = [[.150, .080, .400], [-.05, .30, 1], [-.10, .95, -.25], 'soft', [.70, -1, -.10]]; return {
    body: [[0, 0, 0, 0, 0, 0, 0], [.7, .01, 0, 0, 0, 0, 0], [1.4, .03, 0, 0, .04, -.06, 0], [2.6, 0, 0, 0, 0, 0, 0]], r: [[.1, 0, ...lips], [.65, 1, ...lips], [.95, 1, ...lips], [1.45, 1, ...gone], [1.8, 1, ...off(gone, .02, -.01, .01)], [2.6, 0, ...gone]], also(P, t, D) { lids(P, D, .8 * swell(.6, .75, .9, 1.1)(t)); P.rot('head', 0, 0, .07 * swell(1.0, 1.5, 1.8, 2.5)(t)); }, blink: [2.2],
  }; });
  const limber = told(() => { // an arm over the head and down the side, then a long step back for the calf
    const over = [[.020, -.330, .060], [-.80, .60, .05], [0, -.80, -.20], 'soft', [1, .20, .10]], KNEE = [[.080, .395, .300], [-.30, -.55, .80], [0, -.85, -.50], 'soft', [.80, -.40, -.60]];
    return {
      over: [[0, 0], [.3, .4], [4.0, .4], [4.6, 0], [7.4, 0]], lf: [[0, 0, 0, 0, 0, 0], [4.2, 0, 0, 0, 0, 0]], rf: [[0, 0, 0, 0, 0, 0], [4.2, 0, 0, 0, 0, 0], [4.5, 0, .05, -.18, .25, 0], [4.9, 0, 0, -.40, .30, .10], [5.3, 0, 0, -.40, .12, .10], [6.5, 0, 0, -.40, .12, .10], [6.9, 0, .05, -.20, .25, 0], [7.3, 0, 0, 0, 0, 0]],
      hip: [[0, 0, 0, 0, 0, 0, 0], [1.2, -.03, 0, 0, 0, 0, 0], [2.0, -.03, 0, 0, 0, 0, 0], [3.0, .03, 0, 0, 0, 0, 0], [3.7, .03, 0, 0, 0, 0, 0], [4.4, 0, .01, 0, 0, 0, 0], [5.2, 0, .085, -.02, .12, 0, 0], [6.4, 0, .100, .01, .12, 0, 0], [7.4, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.2, 0, 0, .16, 0, 0, .22], [2.0, 0, 0, .18, 0, 0, .25], [3.0, 0, 0, -.16, 0, 0, -.22], [3.7, 0, 0, -.18, 0, 0, -.25], [4.6, .04, 0, 0, .02, 0, 0], [5.3, .12, 0, 0, .08, 0, 0], [6.4, .14, 0, 0, .10, 0, 0], [7.6, 0, 0, 0, 0, 0, 0]],
      see: [[0, 0, 0], [.6, 0, -.10], [4.3, .1, .16], [6.4, 0, 0]], r: [[.2, 0, ...over], [1.1, 1, ...over], [2.0, 1, ...over], [2.8, 0, ...HIP], [4.5, 0, ...KNEE], [5.3, 1, ...KNEE], [6.3, 1, ...KNEE], [7.2, 0, ...KNEE]], l: [[.2, 0, ...HIP], [1.0, 1, ...HIP], [2.0, 1, ...HIP], [2.8, 1, ...over], [3.7, 1, ...over], [4.5, .2, ...KNEE], [5.3, 1, ...KNEE], [6.3, 1, ...KNEE], [7.2, 0, ...KNEE]], blink: [.7, 2.4, 4.4, 6.5],
    };
  });
  const lowPhoto = told({ // one foot forward and down in the knees, for the sake of the angle
    phone: true, loose: .13, hip: [[0, 0, 0, 0, 0, 0, 0], [.5, 0, .020, .020, .02, 0, 0], [1.3, 0, .105, -.030, .13, 0, 0], [2.6, .015, .105, -.030, .13, 0, 0], [3.4, .015, .125, -.036, .15, .05, 0], [4.7, .015, .120, -.036, .15, .05, 0], [5.5, 0, .020, .020, .02, 0, 0], [6.1, 0, 0, 0, 0, 0, 0]], lf: [[0, 0, 0, 0, 0, 0], [.15, 0, 0, 0, 0, 0], [.42, 0, .040, .090, .05, 0], [.75, 0, 0, .170, 0, 0], [5.2, 0, 0, .170, 0, 0], [5.5, 0, .040, .085, .10, 0], [5.8, 0, 0, 0, 0, 0]],
    rf: [[0, 0, 0, 0, 0, 0], [.6, 0, 0, 0, 0, 0], [1.3, 0, 0, 0, .20, 0], [4.7, 0, 0, 0, .24, 0], [5.3, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.3, .10, 0, 0, .06, 0, 0], [3.0, .08, 0, .03, .02, .03, .03], [4.7, .10, 0, 0, .05, 0, 0], [6.0, 0, 0, 0, 0, 0, 0]],
    see: [[0, 0, 0], [.2, .05, .20], [1.4, 0, -.14], [4.8, 0, .10], [5.4, 0, 0]], r: spell(.8, 1.7, 4.4, 5.4, FRAME.r), l: spell(.9, 1.8, 4.3, 5.3, FRAME.l), blink: [.3, 1.5, 3.4, 4.9],
  });

  // ───── in company, and alone with the music ─────
  const whisper = told((D) => { const by = onFace(D, [.022, .058, .118], [-.10, 1, .06], [-.75, 0, -.66], .115, 'straight', [.80, -1, .10]); return { // closer, a hand beside the mouth, nobody else need know
    hip: [[0, 0, 0, 0, 0, 0, 0], [1.0, 0, .010, -.02, .06, 0, 0], [4.2, 0, .010, -.02, .06, 0, 0], [5.4, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.0, .07, 0, .03, .08, .04, .03], [4.2, .07, 0, .03, .08, .04, .03], [5.5, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.3, -.65, .02], [1.1, 0, 0], [2.6, .55, .02], [3.3, 0, 0]], r: spell(.4, 1.1, 4.0, 5.1, by),
    also(P, t) { P.rot('head', .025 * Math.max(0, wobble(t, 2.1, 1.2, 1.4, 3.9, 4.2)), 0, -.05 * swell(.8, 1.3, 3.9, 4.8)(t)); }, blink: [.35, 1.2, 2.7, 3.4, 5.0],
  }; });
  const WIDE = [[.340, .200, .210], [.35, .30, .85], [-.35, .60, .60], 'spread', [.70, -1, -.40]], CLOSE = [[.115, .190, .290], [-.25, .55, .80], [-.80, .35, -.35], 'soft', [.85, -1, -.10]];
  const talkE = told({ // a long story: so big, it came from over there, and then, just like that
    over: [[0, 0], [1.4, 0], [2.4, .9], [4.2, .9], [5.4, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [1.0, 0, .010, 0, 0, 0, 0], [2.4, 0, .010, 0, 0, .14, 0], [4.0, 0, .020, 0, 0, -.10, 0], [5.6, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.0, -.02, 0, 0, -.05, 0, 0], [2.4, .02, .10, 0, .02, .16, 0], [4.0, .05, -.07, 0, .05, -.10, 0], [5.2, .07, 0, 0, .06, 0, 0], [7.2, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [2.0, .75, -.10], [3.1, 0, 0], [4.5, 0, .20], [5.2, 0, 0]],
    l: [[.1, 0, ...CLOSE], [.6, 1, ...CLOSE], [1.2, 1, ...WIDE], [1.7, 1, ...WIDE], [2.3, 1, ...off(WIDE, .06, -.12, .10, 'point')], [3.0, 1, ...off(WIDE, .06, -.10, .10, 'point')], [3.9, 1, ...CLOSE], [4.6, 1, ...off(CLOSE, 0, .03, .02)], [5.0, 1, ...off(CLOSE, .10, -.02, .02, 'spread')], [5.6, 1, ...off(CLOSE, .10, -.02, .02, 'spread')], [6.8, 0, ...CLOSE]],
    r: [[.1, 0, ...CLOSE], [.65, 1, ...CLOSE], [1.25, 1, ...WIDE], [1.8, 1, ...WIDE], [2.6, 1, ...off(CLOSE, .02, .04, 0)], [3.4, 1, ...off(CLOSE, .02, .06, 0)], [3.9, 1, ...CLOSE], [4.6, 1, ...off(CLOSE, 0, .03, .02)], [5.0, 1, ...off(CLOSE, .10, -.02, .02, 'spread')], [5.6, 1, ...off(CLOSE, .10, -.02, .02, 'spread')], [6.9, 0, ...CLOSE]], also(P, t) { const n = .05 * Math.max(0, wobble(t, 1.5, 4.9, 5.1, 6.2, 6.6)); P.rot('head', n, 0, 0); P.rot('neck', n * .5, 0, 0); }, blink: [.7, 2.05, 3.2, 4.55, 5.3, 6.9],
  });
  const nodAlong = told({ // both hands put away, all ears
    over: [[0, 0], [.8, 0], [2.0, 1], [4.8, 1], [6.2, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.6, .01, 0, 0, .03, 0, 0], [5.0, .01, 0, 0, .03, 0, 0], [6.4, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [2.9, .28, .22], [3.8, 0, .02], [5.6, 0, 0]], l: spell(.3, 1.3, 5.2, 6.3, POCKET), r: spell(.4, 1.4, 5.1, 6.2, POCKET),
    also(P, t) { const n = .07 * (Math.max(0, wobble(t, 1.4, 1.5, 1.7, 2.5, 2.8)) + Math.max(0, wobble(t, 1.1, 4.0, 4.2, 5.1, 5.4))); P.rot('head', n, 0, -.05 * swell(1.2, 2.0, 4.6, 5.8)(t)); P.rot('neck', n * .5, 0, 0); }, blink: [1.4, 2.95, 3.85, 5.7],
  });
  const SNAP = [[.250, .270, .170], [-.20, .30, .95], [-.90, -.10, -.20], 'pinch', [.60, -1, -.60]];
  /** Nobody is meant to see it: heels, knees, shoulders and the head, two beats a second. */
  const groove = told({
    sway: 2, over: [[0, 0], ...[0, 1, 2, 3].flatMap((i) => [[i + .1, i % 2 ? .75 : .15], [i + .6, i % 2 ? .15 : .75]]), [4, 0]], hip: [[0, 0, .006, 0, 0, 0, 0], ...Array.from({ length: 8 }, (_, i) => [[i * .5 + .15, 0, .022, 0, 0, 0, 0], [i * .5 + .40, 0, .004, 0, 0, 0, 0]]).flat(), [4, 0, .006, 0, 0, 0, 0]],
    lf: [[0, 0, 0, 0, 0, 0], ...again(0, 4, 4, (t, k) => [t, 0, 0, 0, .20 * k, 0]).slice(1)], rf: [[0, 0, 0, 0, 0, 0], [.02, 0, 0, 0, .001, 0], ...again(.5, 3.5, 3, (t, k) => [t, 0, 0, 0, .16 * (1 - k), 0]), [4, 0, 0, 0, 0, 0]], see: [[0, 0, .10], [1.8, .25, .04], [3.2, 0, .10]],
    l: [[.1, 0, ...SNAP], [.7, .75, ...SNAP], ...again(1, 3, 2, (t, k) => [t, .85, ...off(SNAP, .02 * k, -.035 * k, .01)]), [3.8, 0, ...SNAP]], r: [[.2, 0, ...SNAP], [.8, .85, ...SNAP], ...again(1, 3, 2, (t, k) => [t, .95, ...off(SNAP, .02 * (1 - k), -.035 * (1 - k), .01)]), [3.9, 0, ...SNAP]],
    also(P, t, D) { const b = Math.max(0, Math.sin(TAU * 2 * t - .4)); P.rot('neck', .05 * b, 0, 0); P.rot('head', .11 * b, 0, .05 * Math.sin(TAU * .5 * t)); P.rot('chest', .02 * b, .06 * Math.sin(TAU * .5 * t), 0); lids(P, D, .35 * swell(.8, 1.4, 2.6, 3.2)(t)); }, blink: [.6, 3.3],
  });
  /** Side, together, side, together, and the arms swing with it. */
  const dance3 = told(() => { const s = .20, step = (a, b, v0, v1) => [[a, v0, 0, 0, 0, 0], [(a + b) / 2, (v0 + v1) / 2, .055, 0, .10, 0], [b, v1, 0, 0, 0, 0]], SW = [[.250, .300, .190], [-.30, .10, 1], [-.85, 0, -.30], 'hold', [.60, -.80, -.80]]; return {
    sway: 2, loose: .16, over: [[0, 0], [.30, .3], [.75, 1], [1.5, .85], [1.8, .4], [2.35, 0], [3.2, 0]], rf: [[0, 0, 0, 0, 0, 0], ...step(.05, .45, 0, s), [2.40, s, 0, 0, 0, 0], ...step(2.45, 2.85, s, 0), [3.2, 0, 0, 0, 0, 0]], lf: [[0, 0, 0, 0, 0, 0], ...step(.85, 1.25, 0, -s), ...step(1.65, 2.05, -s, 0), [3.2, 0, 0, 0, 0, 0]],
    hip: [[0, 0, .02, 0, 0, 0, 0], [.4, -.10, .05, 0, 0, .14, 0], [.8, -.17, .02, 0, 0, .10, 0], [1.2, -.20, .05, 0, 0, 0, 0], [1.6, -.18, .02, 0, 0, -.10, 0], [2.0, -.09, .05, 0, 0, -.14, 0], [2.4, -.03, .02, 0, 0, -.10, 0], [2.8, .02, .05, 0, 0, 0, 0], [3.2, 0, .02, 0, 0, 0, 0]], body: [[0, .02, 0, 0, .03, 0, 0], [.6, .04, -.06, 0, .05, -.10, .03], [1.6, .02, 0, 0, .03, 0, 0], [2.2, .04, .06, 0, .05, .10, -.03], [3.2, .02, 0, 0, .03, 0, 0]],
    l: again(0, 3.2, 2, (t, k) => [t, 1, ...off(SW, .02 + .05 * k, -.06 * k, .07 * (1 - 2 * k))]), r: again(0, 3.2, 2, (t, k) => [t, 1, ...off(SW, .07 - .05 * k, -.06 * (1 - k), .07 * (2 * k - 1))]), also(P, t) { const b = Math.max(0, Math.sin(TAU * 2.5 * t / 2 - .3)); P.rot('head', .07 * b, 0, .05 * Math.sin(TAU * t / 1.6)); }, blink: [.9, 2.5],
  }; });
  const stampCold = told(() => { const HUG = { l: [[-.115, .180, .215], [-1, .30, -.25], [0, -.10, -1], 'soft', [.80, -1, .10]], r: [[-.095, .235, .285], [-1, .25, -.30], [0, -.10, -1], 'soft', [.80, -1, .10]] }; return { // arms round oneself, from one foot to the other
    sway: 2, over: [[0, 0], [.55, .1], [1.0, .9], [1.6, .1], [2.1, .9], [2.7, .1], [3.2, .9], [4.2, 0]], lf: [[0, 0, 0, 0, 0, 0], [.75, 0, 0, 0, 0, 0], [1.05, 0, .06, 0, .15, 0], [1.35, 0, 0, 0, 0, 0], [1.9, 0, 0, 0, 0, 0], [2.15, 0, .06, 0, .15, 0], [2.45, 0, 0, 0, 0, 0], [3.0, 0, 0, 0, 0, 0], [3.25, 0, .06, 0, .15, 0], [3.55, 0, 0, 0, 0, 0]], rf: [[0, 0, 0, 0, 0, 0], [1.4, 0, 0, 0, 0, 0], [1.65, 0, .06, 0, .15, 0], [1.9, 0, 0, 0, 0, 0], [2.5, 0, 0, 0, 0, 0], [2.75, 0, .06, 0, .15, 0], [3.0, 0, 0, 0, 0, 0]],
    body: [[0, 0, 0, 0, 0, 0, 0], [.8, .04, 0, 0, .09, 0, 0], [3.4, .04, 0, 0, .09, 0, 0], [4.2, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.6, .4, .05], [2.3, -.4, .05], [3.4, 0, 0]], l: spell(.1, .8, 3.4, 4.1, HUG.l), r: spell(.15, .85, 3.35, 4.05, HUG.r), also(P, t) { const u = .022 * swell(.3, .9, 3.3, 4.0)(t), q = .008 * wobble(t, 6, .9, 1.3, 2.9, 3.3); P.move('lUpperArm', 0, u, 0); P.move('rUpperArm', 0, u, 0); P.rot('chest', 0, q, 0); }, blink: [.65, 2.35, 3.5],
  }; });
  const crumbs = told(() => { const BOWL = [[.050, .330, .215], [-.75, .10, .60], [0, 1, -.15], 'soft', [.80, -.90, -.30]], TAKE = [[.030, .285, .245], [-.72, -.50, .35], [-.20, -.90, -.10], 'pinch', [.90, -.60, 0]], TOSS = [[.190, .340, .400], [.05, -.10, 1], [-.20, -.90, .20], 'spread', [.70, -1, -.40]]; return { // a pinch out of the hollow hand and down to whoever is hungry
    hip: [[0, 0, 0, 0, 0, 0, 0], [1.0, 0, .012, -.02, .08, 0, 0], [4.8, 0, .012, -.02, .08, 0, 0], [6.0, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.2, .07, 0, 0, .07, 0, 0], [2.0, .09, .03, 0, .08, .08, 0], [2.8, .07, 0, 0, .07, 0, 0], [3.8, .09, .03, 0, .08, .08, 0], [4.8, .06, 0, 0, .06, 0, 0], [6.0, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.4, .10, .30], [1.7, -.15, .45], [2.5, .05, .32], [3.5, -.20, .45], [5.0, 0, 0]],
    l: spell(.2, 1.0, 4.9, 5.9, BOWL), r: [[.4, 0, ...TAKE], [1.1, 1, ...TAKE], [1.45, 1, ...TAKE], [1.95, 1, ...TOSS], [2.2, 1, ...off(TOSS, .02, .01, .01)], [2.9, 1, ...TAKE], [3.25, 1, ...TAKE], [3.75, 1, ...off(TOSS, .05, 0, -.02)], [4.05, 1, ...off(TOSS, .06, .01, -.02)], [5.0, 0, ...TOSS]], blink: [.45, 2.55, 5.1],
  }; });

  const list = [ // [name, frames, seconds, pose, once, touch] as in MORE
    ['cupStand', 40, 8.2, cupStand, false, 'l'], ['cupSip', 40, 6.4, cupSip, false, 'r'], ['cupWarm', 40, 7.4, cupWarm, false, true], ['cupTalk', 40, 7, cupTalk], ['caneStand', 36, 8.4, caneStand], ['caneTalk', 40, 6.8, caneTalk], ['caneRest', 44, 9.2, caneRest, false, true],
    ['readMap', 56, 10, readMap, true, true], ['eatSnack', 52, 9, eatSnack, true, true], ['drink', 40, 5.6, drink, true, true], ['neckRoll', 36, 4.4, neckRoll, true, 'r'], ['fixHair', 32, 3.1, fixHair, true, true], ['fixCoat', 32, 3.4, fixCoat, true, true], ['patPockets', 40, 4, patPockets, true, true], ['tipHat', 28, 2.5, tipHat, true, 'r'], ['fixGlasses', 26, 2.3, fixGlasses, true, 'r'],
    ['waveBig', 40, 3.4, waveBig, true], ['blowKiss', 30, 2.7, blowKiss, true, 'r'], ['limber', 52, 7.8, limber, true, true], ['lowPhoto', 48, 6.4, lowPhoto, true, true], ['whisper', 40, 5.6, whisper, false, 'r'], ['talkE', 56, 7.4, talkE], ['nodAlong', 36, 6.6, nodAlong, false, true], ['groove', 48, 4, groove], ['dance3', 44, 3.2, dance3], ['stampCold', 44, 4.2, stampCold, false, true], ['crumbs', 40, 6, crumbs, false, true],
  ];
  const m = (G) => (k, d, o) => ({ ...G, stride: G.stride * k, reach: G.reach * k, dur: G.dur * d, ...o });
  return {
    list,
    /** A walk with something in the hand has a start, a stop and glances of its own, because the hand never comes down. */
    moods(G) { const g = m(G); return {
      walkCup: g(.93, 1.04, { hold: 'keep', keep: cupKeep, chest: G.chest * .6, lean: G.lean - .012, asym: 0 }),
      walkCane: g(.84, 1.10, { hold: 'keep', keep: caneKeep, lean: G.lean + .040, curl: .11, gaze: G.gaze + .05, yaw: G.yaw * .7, chest: G.chest * .4, arm: G.arm * .55, elbow: G.elbow * .9, strike: G.strike * .62, push: G.push * .72, lift: G.lift * .75, knee: .984, float: .06, drop: .009, asym: 0 }),
    }; },
    walks(G) { const g = m(G); return [
      ['walkStrut', 40, g(1.04, 1.02, { lean: -.018, curl: -.05, gaze: G.gaze - .03, yaw: G.yaw * 1.45, chest: G.chest * 1.35, roll: G.roll * 1.45, shift: G.shift * 1.15, track: G.track * .45, arm: G.arm * 1.12, sway: G.sway * 1.4, fling: G.fling * 1.4, float: -.12, loose: 1.3 })],
      ['walkBop', 40, g(.94, 1.0, { lean: G.lean + .012, curl: .03, gaze: G.gaze + .05, roll: G.roll * 1.5, shift: G.shift * 1.35, sling: G.sling + .020, nod: .050, arm: G.arm * .9, elbow: G.elbow + .12, asym: G.asym * 2.4, lift: G.lift * 1.15, float: .12, drop: .012, loose: 1.8 })],
      ['walkArms', 40, g(.90, 1.02, { hold: 'folded', lean: G.lean + .010, curl: .05, gaze: G.gaze + .04, hunch: .006, chest: G.chest * .4 }), null, 0, true],
    ]; },
  };
}
