// FITTING. The seamless people of figure.js on skeletons they were not made for: clients and street characters have bones, measures and clips of their own.
// Nothing is sculpted twice. The finished man or woman is laid over the other skeleton: heights by heights, the trunk by the coat of that character, the arms by
// their own shoulder, elbow and wrist. What each of them wears on top stays with its own file.
//
//   const F = fit(D, her)          D = { shoulder, elbow, wrist, hipX, hipY, kneeY, spineY, chestY, neckY, headY, headZ, headS, handScale, bones }
//   F.garment(coat, hem, top)      { coat, body(b, lod, how) }: the coat with its round shoulders, for things that lie on it, and the cloth itself
//   F.legs(b, lod, how), F.hand(b, s, lod, how), F.head(b, lod, H, W, old, dress), F.W (skin weights)
import { PAL } from '../style.js';
import { mix } from '../kit.js';
import { MAN, WOMAN, MOUTH, buildHead } from '../people.js';
import { blockOf, cutAt, put, armOf, HEAD } from '../figure.js';

const PI = Math.PI, TAU = PI * 2, Z0 = -.004;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Straight from point to point through [[x, y], ...], and on beyond both ends. */
const line = (P) => (x) => { let i = 1; while (i < P.length - 1 && x > P[i][0]) i++; const [a, b] = P[i - 1], [c, d] = P[i]; return b + (x - a) * (d - b) / (c - a); };
const SKIRT = ['coatL', 'coatFL', 'coatFR', 'coatR', 'coatBR', 'coatBL'], side = (s) => (s > 0 ? 'l' : 'r');

export function fit(D, her = false) {
  const T = her ? WOMAN : MAN, B = blockOf(T), M = B.M, armT = armOf(T), armD = armOf(D), I = Object.fromEntries(D.bones.map((b, i) => [b.name, i])), size = (D.shoulder[1] - D.spineY) / (T.shoulder[1] - T.spineY), topT = T.K[T.K.length - 1][0];
  const back = line([[D.spineY, T.spineY], [D.shoulder[1], T.shoulder[1]]]), girth = line(T.K), pit = D.shoulder[1] - (T.shoulder[1] - M.pit) * size;

  // ───────────── weights: wide, overlapping shares, as in people.js
  const best = (w) => { const o = []; for (let i = 0; i < w.length; i += 2) if (w[i + 1] > .004) o.push([w[i], w[i + 1]]); o.sort((p, q) => q[1] - p[1]); const r = []; for (let i = 0; i < Math.min(4, o.length); i++) r.push(o[i][0], o[i][1]); return r; };
  const torso = (x, y) => {
    const a = ss(D.spineY - .09 * size, D.spineY + .09 * size, y), c = ss(D.chestY - .10 * size, D.chestY + .10 * size, y), w = [I.root, 1 - a, I.spine, a * (1 - c), I.chest, a * c];
    if (I.lClav !== undefined) { const S = D.shoulder[1], k = .85 * ss(.06, .16, Math.abs(x)) * ss(S - .13, S - .03, y); if (k > .004) { for (let i = 1; i < 6; i += 2) w[i] *= 1 - k; w.push(I[side(x) + 'Clav'], k); } } return w;
  };
  const panels = (x, y, z) => { const t = (Math.atan2(z / .17, x / .20) / (PI / 3) + 6) % 6, i = Math.floor(t) % 6, k = ss(0, 1, t - Math.floor(t)), w = ss(D.hipY + .035, D.hipY - .05, y); return [I.root, 1 - w, I[SKIRT[i]], (1 - k) * w, I[SKIRT[(i + 1) % 6]], k * w]; };
  const cloth = (a, x, y, z) => { const w = y < D.hipY + .035 ? panels(x, y, z) : torso(x, y); if (a < .004) return best(w); const p = side(x), f = ss(D.elbow[1] + .095 * size, D.elbow[1] - .095 * size, y); for (let i = 1; i < w.length; i += 2) w[i] *= 1 - a; return best([...w, I[p + 'UpperArm'], (1 - f) * a, I[p + 'ForeArm'], f * a]); };
  const W = {
    cloth, coat: (x, y, z) => cloth(y > pit - .05 ? B.share(x * T.shoulder[0] / D.shoulder[0], back(y), 0, 0) : 0, x, y, z),
    trousers: (x, y) => { const l = ss(-.022, .022, x), t = ss(D.hipY + .045, D.hipY - .12, y), k = ss(D.kneeY + .10, D.kneeY - .10, y), f = .5 * ss(D.ankleY + .10, D.ankleY - .02, y), one = (p, w) => [I[p + 'Thigh'], t * (1 - k) * w, I[p + 'Shin'], t * k * (1 - f) * w, I[p + 'Foot'], t * k * f * w]; return best([I.root, 1 - t, ...one('l', l), ...one('r', 1 - l)]); },
    /** Head, jaw and neck in one skin. v, x, z in head units: the jaw carries chin and lower lip, the cheeks stretch between. */
    nape: (y, k, x, v, z) => {
      const j = lerp(ss(MOUTH + .0012, MOUTH - .0012, v), .7 * ss(.078, .026, v), ss(.022, .050, Math.abs(x))) * ss(-.045, -.010, v) * ss(-.010, .050, z) * (1 - k), h = 1 - j; if (k < .01) return j > .004 ? best([I.head, h, I.jaw, j]) : [I.head, 1];
      const a = ss(D.neckY - .045, D.neckY + .035, y), c = ss(D.neckY + .025, D.neckY + .105, y); return best([I.jaw, j, I.head, h * (1 - k + k * a * c), I.neck, h * k * a * (1 - c), I.chest, h * k * (1 - a)]);
    },
    /** The line of the mouth opens: its upper edge stays, its lower edge goes with the jaw, the corners share. */
    lip: (at, w) => (X, Y) => { const x = X / D.headS, q = ss(w * .72, w * 1.02, Math.abs(x)), low = Y < D.headY + at(x) * D.headS - 1e-5 ? 1 : 0; return best([I.jaw, lerp(low, .35, q), I.head, 1 - lerp(low, .35, q)]); },
  };

  // ───────────── cloth
  /** coat(angle, height) as the character's file draws it. */
  function garment(coat, hem, top) {
    const h0 = T.K[0][0], highD = Math.max(D.spineY - .06 * size, hem + .13), highT = back(highD), Y = line([[h0, hem], [highT, highD], [T.shoulder[1], D.shoulder[1]], [topT, top]]), down = line([[hem, h0], [highD, highT], [D.shoulder[1], T.shoulder[1]], [top, topT]]), tall = D.hipY;
    const bends = [tall + .035, tall + .012, tall - .008, tall - .028, tall - .055, tall - .16].filter((y) => y > hem + .02);
    const round = (a, y) => { const p = coat(a, y), g = B.bulge(a, down(y)); if (g > 0) { const l = Math.hypot(p[0], p[2] - Z0) || 1; p[0] += p[0] / l * g; p[2] += (p[2] - Z0) / l * g; } return p; };
    /**
     * how = { col, lining, gloss, sleeves (their colour), limb (how thick the arms are), end (metres down the arm where the sleeve stops), band [colour, height] at the wrist, inner (what one sees looking up the sleeve), skirt = { col, from }: another colour below a height, tuck = how far (0..1) the shoulders draw in to leave room for a blanket,
     * quilt [height, depth] of the stitched tubes on the arms, colorAt(height, angle), open = { col, path: [[height, half width], ...] } or a list of them, one inside the other: what is worn under it, seen between the fronts; it is cut into the cloth, so nothing can poke through }
     */
    const body = (b, lod, { col, lining, gloss = 0, sleeves = null, limb = 1, end = armD.A + armD.B, band = null, inner = PAL.umber, quilt = null, colorAt = null, open = null, skirt = null, tuck = 0, fine = !!quilt }) => {
      const cuff = T.cuff, k1 = armD.A / armT.A, k2 = (end - armD.A) / (cuff - armT.A), way = (t) => (t < 0 ? t : t < armT.A ? t * k1 : armD.A + (t - armT.A) * k2), rib = band && !lod ? cuff - band[1] / k2 : 9, c = [0, 0, 0], e = [0, 0, 0], q = quilt && !lod ? quilt : null;
      const arms = { only: (X, i) => X[i + 4] > .5 }, trunk = { only: (X, i) => X[i + 4] <= .5 }, at = (y) => { const v = down(y); return (X, i) => X[i + 1] - v; }, wrist = (t) => (X, i) => t - X[i + 5];
      const under = [].concat(open || []), gaps = under.map(({ path }) => { const slot = line(path); return (X, i) => { if (X[i + 4] > .5 || X[i + 10] < .02) return -1; const y = Y(X[i + 1]); return slot(y) - Math.abs(X[i + 8]) * coat(0, y)[0] / girth(X[i + 1]); }; }), seen = (X) => { let g = 0; gaps.forEach((f, i) => { if (f(X, 0) > 0) g = 3 + i; }); return g; };
      const cuts = [[(X, i) => X[i + 1] - h0, { ...trunk, drop: true }], [wrist(cuff), { ...arms, drop: true }]]; if (sleeves != null) cuts.push([(X, i) => X[i + 4] - .5]); if (rib < 1) cuts.push([wrist(rib), arms]); if (!lod) for (const y of bends) cuts.push([at(y), trunk]);
      if (open) cuts.push([(X, i) => X[i + 8], { only: (X, i) => X[i + 4] <= .5 && X[i + 10] > .02 }], ...gaps.map((f) => [f, trunk]), [(X, i) => X[i + 10] - .02, trunk]);
      if (skirt) cuts.push([at(skirt.from), trunk], [at(skirt.from - .003), trunk]);
      const m = cutAt(B.cloth(lod ? 'far' : fine ? 'fine' : 'near'), cuts), first = b.skin;
      put(b, m, {
        gloss: (g) => (g > 2 ? 0 : gloss), bones: (X, i, x, y, z) => cloth(X[i + 4], x, y, z),
        move: (X, i, o) => {
          const s = X[i + 4] > .02 ? X[i + 4] : 0, x = X[i], y = X[i + 1], z = X[i + 2]; o[0] = o[1] = o[2] = 0;
          if (s < 1) { const p = coat(Math.atan2(X[i + 7], X[i + 6]), Y(y)); if (tuck) { const k = 1 - tuck * ss(.09, .16, Math.abs(p[0])) * ss(pit, pit + .06, p[1]); p[0] *= k; p[2] *= k; } const u = X[i + 8], w = X[i + 10] - Z0, l = Math.hypot(u, w) || 1; let dx = x - u, dz = z - X[i + 10]; if (dx * u + dz * w < 0) { const f = Math.min(3, Math.hypot(p[0], p[2] - Z0) / l); dx *= f; dz *= f; } const h = 1 - s; o[0] = (p[0] + dx) * h; o[1] = (p[1] + y - X[i + 9]) * h; o[2] = (p[2] + dz) * h; }
          if (s > 0) { const t = X[i + 5], g = Math.sign(x), v = way(t); armT.at(t, c); armD.at(v, e); const dx = x - c[0] * g, dy = y - c[1], dz = z - c[2], l = Math.hypot(dx, dy, dz) || 1, f = limb * (1 - 1.6 * tuck * ss(.24, .10, v)) + (q ? q[1] * (Math.abs(Math.sin(PI * (v - .01) / q[0])) ** .6 - .35) * ss(-.02, .06, v) * ss(end, end - .03, v) / l : 0); o[0] += (e[0] * g + dx * f) * s; o[1] += (e[1] + dy * f) * s; o[2] += (e[2] + dz * f) * s; }
        },
        tag: (X) => (X[4] > .5 ? (X[5] > rib ? 1 : 2) : skirt && X[1] < down(skirt.from) - 1e-6 ? 99 : seen(X)),
        paint: (X, i, g) => (g === 1 ? band[0] : g === 2 ? sleeves ?? col : g === 99 ? skirt.col : g > 2 ? under[g - 3].col : (colorAt && colorAt(Y(X[i + 1]), Math.atan2(X[i + 7], X[i + 6]))) || col),
      }); b.skin = W.coat;
      // The hem turns over into the lining, which faces inwards and bends where the cloth does.
      const n = lod ? 12 : 32, row = (y, r) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, p = coat(a, y); return [p[0] - Math.cos(a) * r, p[1], p[2] - Math.sin(a) * r]; });
      const low = hem + .001, high = Math.min(pit - .02, Math.max(hem + (lod ? .16 : .26), D.hipY + .05)), folds = (lod ? [] : [hem + .03, hem + .10, ...bends]).filter((y) => y > low + .012 && y < high - .012).sort((p, r) => p - r);
      b.paint(skirt ? skirt.col : col, { gloss }).loft(lod ? [row(hem + .020, .001), row(hem - .0006, -.0018), row(hem + .0015, .007)] : [row(hem + .014, .0012), row(hem + .010, -.0016), row(hem + .0004, -.0018), row(hem - .0006, .001), row(hem + .0015, .007)], { capStart: false, capEnd: false });
      const ys = [low, ...folds, high], R = ys.map((y) => row(y, lerp(.0065, .017, ss(0, .28, y - hem)))); b.paint(lining); inside(b, R);
      const U = R[R.length - 1]; b.paint(mix(lining, PAL.ink, .6)); fan(b, U);
      // The turned edge of the sleeves and the dark inside them.
      const [rx, rz] = T.wristR, l = limb, edge = band && !lod ? band[0] : sleeves ?? col;
      for (const s of [1, -1]) b.at({ sx: s }, () => { b.skin = (x, y, z) => cloth(1, x, y, z); b.paint(edge, { gloss }); rings(b, lod ? [[end - .012, rx * l + .001, rz * l + .001], [end, rx * l + .001, rz * l + .001], [end - .016, .015, .019]] : [[end - .060, rx * l - .006, rz * l - .006], [end - .012, rx * l - .001, rz * l - .001], [end - .009, rx * l + .0016, rz * l + .0016], [end - .0006, rx * l + .0016, rz * l + .0016], [end + .001, rx * l - .002, rz * l - .002], [end - .020, rx * l - .006, rz * l - .006], [end - .021, .015, .019]], lod ? 6 : 16, { capStart: false, capEnd: false, colorAt: (i) => (i > (lod ? 1 : 4) ? inner : null) }); });
      b.skin = first;
    };
    return { coat: round, body, hem, top };
  }
  /** Rings round the left arm: rows [metres down the arm, half width, half depth]. */
  const rings = (b, rows, n, opts) => {
    const a = [0, 0, 0], q = [0, 0, 0]; return b.loft(rows.map(([t, rx, rz]) => {
      armD.at(t, a); const v = t > armD.A ? D.wrist : D.shoulder, o = D.elbow, f = t > armD.A ? 1 : -1, d = [0, 1, 2].map((i) => (v[i] - o[i]) * f), l = Math.hypot(...d); d.forEach((_, i) => { d[i] /= l; });
      const u = [1 - d[0] * d[0], -d[0] * d[1], -d[0] * d[2]], w = Math.hypot(...u); u.forEach((_, i) => { u[i] /= w; }); q[0] = d[1] * u[2] - d[2] * u[1]; q[1] = d[2] * u[0] - d[0] * u[2]; q[2] = d[0] * u[1] - d[1] * u[0]; const r = [...q], p = [...a];
      return Array.from({ length: n }, (_, j) => { const k = j / n * TAU, c = Math.cos(k) * rx, s = Math.sin(k) * rz; return [0, 1, 2].map((i) => p[i] + u[i] * c + r[i] * s); });
    }), opts);
  };

  // ───────────── legs
  const legY = (hem) => line([[T.legHem, hem], [T.kneeY, D.kneeY], [T.hipY, D.hipY], [1.03, D.hipY + .10 * size]]);
  /** Trousers from hem to hem: how = { col, w (thickness), hips (of the seat alone), hem, low, from (another colour below a height) }. */
  function legs(b, lod, { col, w = 1, hips = 1, hem = T.legHem, low = null, from = 0 }) {
    const Y = legY(hem), seat = hips * (D.hipX + .062 * w) / (T.hipX + .062), dark = mix(low ?? col, PAL.ink, .5), at = low != null ? line([[hem, T.legHem], [D.kneeY, T.kneeY]])(from) : 0; let m = B.legs(lod ? 'far' : 'near'); if (low != null) m = cutAt(m, [[(X, i) => X[i + 1] - at]]);
    const first = b.skin; put(b, m, { bones: (X, i, x, y) => W.trousers(x, y), tag: low != null ? (X) => (X[1] < at ? 1 : 0) : null, paint: (X, i, g) => (X[i + 1] < T.legHem + .0015 ? dark : g ? low : col), move: (X, i, o) => { const x = X[i], y = X[i + 1], q = ss(T.hipY + .02, T.hipY - .16, y), s = Math.sign(x); o[0] = lerp(x * seat, s * Math.max(0, D.hipX + (Math.abs(x) - T.hipX) * w), q); o[1] = Y(y); o[2] = X[i + 2] * w * lerp(hips, 1, q); } }); b.skin = first;
  }
  /** Surface of the left trouser leg, for what is sewn on it: (angle, height) => point. */
  const legForm = (w = 1, hem = T.legHem) => { const Y = legY(hem), R = M.legs.map(([x, y, z, rx, rz]) => [Y(y), D.hipX + (x - T.hipX) * w, z * w, rx * w, rz * w]).reverse(), at = [1, 2, 3, 4].map((c) => line(R.map((r) => [r[0], r[c]]))); return (a, y) => [at[0](y) + Math.cos(a) * at[2](y), y, at[1](y) + Math.sin(a) * at[3](y)]; };

  // ───────────── hands
  /** In a frame whose origin is the wrist of the left hand, scaled to hand units. bind = { palm, finger(name), thumb } skin functions; glove = { col, tip (0..1: bare fingers from there), only: [fingers] }; arm = metres of bare forearm above the wrist. */
  function hand(b, lod, { skin, bind, fat = 1, width = 1, nails = null, glove = null, gloss = 0, arm = 0 }) {
    let m = B.open(lod ? 'far' : 'near'); const { tip = 9, only = null } = glove || {}, deep = mix(skin, PAL.brick, .16), palm = mix(skin, PAL.cream, .22), own = [0, 1, 2, 3].map((i) => bind.finger(['Index', 'Middle', 'Ring', 'Little'][i])).concat(bind.thumb), G = glove && !lod, worn = (X, i) => { const f = Math.round(X[i + 6]); return !(X[i + 5] > tip) && (f < 0 || f > 3 || !only || only.includes(f) || X[i + 5] < .04); };
    const cuts = []; if (G && tip < 1) cuts.push([(X, i) => tip - X[i + 5]]); if (G && only) cuts.push([(X, i) => .04 - X[i + 5]]); if (cuts.length) m = cutAt(m, cuts);
    const E = b.M.elements, first = b.skin, f = 1 + (fat - 1) * .8, d = 1 + (width - 1) * .9;
    put(b, m, {
      ao: .8, gloss, tag: G ? (X) => (worn(X, 0) ? 1 : 0) : null, move: (X, i, o) => { o[0] = X[i] * f; o[1] = X[i + 1]; o[2] = X[i + 2] * d; },
      bones: (X, i, x, y, z) => { const n = Math.round(X[i + 6]); return (n < 0 ? bind.palm : own[n])(E[0] * x + E[4] * y + E[8] * z + E[12], E[1] * x + E[5] * y + E[9] * z + E[13], E[2] * x + E[6] * y + E[10] * z + E[14]); },
      paint: (X, i, g) => { if (glove && (lod ? tip > .9 || X[i + 5] < tip : g)) return glove.col; const y = X[i + 1], c = mix(skin, deep, .7 * X[i + 4]); return X[i] < -.008 && y < -.02 ? mix(c, palm, .6) : c; },
    });
    if (nails != null && !lod && !(glove && tip > 1)) ['Index', 'Middle', 'Ring', 'Little'].forEach((name, i) => { const t = B.openTips[name]; b.skin = own[i]; b.at({ x: t[0] * f, y: t[1], z: t[2] * d, rz: t[3] }, () => b.paint(nails, { gloss: .35 }).ball({ r: 1, sx: .0022, sy: .0062, sz: .0046, seg: 8, rows: 5 })); });
    if (arm) { const n = lod ? 6 : 14, [pw, pt] = M.hand.palm, top = arm / D.handScale, u = [0, 1, 2].map((c) => D.elbow[c] - D.wrist[c]); b.skin = bind.palm; b.paint(skin).loft([top, ...[.075, .040, .012].slice(lod ? 1 : 0).filter((y) => y < top - .01)].map((y) => { const k = .97 + 1.2 * y, x = u[0] / u[1] * y, z = u[2] / u[1] * y; return Array.from({ length: n }, (_, j) => { const a = j / n * TAU; return [x + Math.cos(a) * .0188 * pt * k * f, y, z + Math.sin(a) * .0250 * pw * k * d]; }); }), { capEnd: false }); }
    b.skin = first;
  }

  // ───────────── heads
  /** H = headFor(...) of people.js; own = { eye(s), lid(s), brow(s) }; old = the skull their hair, hats and beards were drawn on: dress(b) draws them there, and they are carried over to the new one. */
  function head(b, lod, H, own, old, dress) {
    b.at({ y: D.headY, z: D.headZ, s: D.headS }, () => {
      b.skin = own.eye(1); buildHead(b, H, lod, { ...W, ...own, shut: true }, D);
      const from = b.P.n; dress(b); const move = reseat(old, H.form), P = b.P, s = D.headS, o = [0, 0, 0];
      for (let i = from; i < P.n; i += 3) { move((P.a[i]) / s, (P.a[i + 1] - D.headY) / s, (P.a[i + 2] - D.headZ) / s, o); P.a[i] = o[0] * s; P.a[i + 1] = o[1] * s + D.headY; P.a[i + 2] = o[2] * s + D.headZ; }
    });
  }
  return { T, W, size, pit, reach: armD.A + armD.B, garment, legs, legForm, hand, head, rings };
}

/** Triangles between rows of points, facing inwards. */
function inside(b, R) {
  const n = R[0].length, V = R.flat(), T = []; for (let i = 0; i + 1 < R.length; i++) for (let j = 0; j < n; j++) { const a = i * n + j, c = i * n + (j + 1) % n; T.push([a, c, a + n], [c, c + n, a + n]); } mesh(b, V, T);
}
/** A dark disc high up inside, so that nobody sees through the coat from below. */
function fan(b, U) { const n = U.length, V = [...U, [0, U[0][1], Z0]]; mesh(b, V, U.map((_, j) => [n, j, (j + 1) % n])); }
function mesh(b, V, T) {
  const N = V.map(() => [0, 0, 0]); for (const [p, q, r] of T) { const A = V[p], B = V[q], C = V[r], u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; for (const i of [p, q, r]) for (let c = 0; c < 3; c++) N[i][c] += m[c]; }
  const id = V.map((p, i) => b.vert(p[0], p[1], p[2], ...N[i])); for (const t of T) b.tri(id[t[0]], id[t[1]], id[t[2]]);
}

// Heights on the old skulls and on these: chin, mouth, under the nose, eyes, brows, crown.
const FACE = line([[0, 0], [.045, .052], [.0665, .080], [.1172, .1285], [.139, .1580], [.175, .1835], [HEAD, HEAD]]), AXIS = (v) => lerp(.055, -.012, ss(.004, .075, v));
const NA = 64, NV = 56, level = (j) => HEAD * (1 - (1 - j / NV) ** 2), MID = [0, .125, -.012]; // rows of the table lie closest together at the crown
/** Radius of a head round its leaning axis, by true angle and height. */
function radii(form, axis) {
  const R = new Float32Array((NV + 1) * NA);
  for (let j = 0; j <= NV; j++) {
    const v = level(j), z = axis(v), P = Array.from({ length: 96 }, (_, i) => { const p = form(i / 96 * TAU, clamp(v, .001, HEAD - .0004)); return [p[0], p[2] - z]; });
    for (let i = 0; i < NA; i++) { const a = i / NA * TAU, c = Math.cos(a), s = Math.sin(a); let r = 0; for (let q = 0; q < 96; q++) { const [ax, az] = P[q], [bx, bz] = P[(q + 1) % 96], d1 = az * c - ax * s, d2 = bz * c - bx * s; if (d1 * d2 > 0 || d1 === d2) continue; const t = d1 / (d1 - d2), h = lerp(ax, bx, t) * c + lerp(az, bz, t) * s; if (h > r) r = h; } R[j * NA + i] = r; }
  }
  return (a, v) => { const f = (1 - Math.sqrt(1 - clamp(v / HEAD))) * NV, j = Math.min(NV - 1, Math.floor(f)), q = f - j, g = ((a / TAU) % 1 + 1) % 1 * NA, i = Math.floor(g) % NA, k = (i + 1) % NA, p = g - Math.floor(g); return lerp(lerp(R[j * NA + i], R[j * NA + k], p), lerp(R[(j + 1) * NA + i], R[(j + 1) * NA + k], p), q); };
}
/** How far the skin is from the middle of the skull in a direction. */
function reach({ r: R, axis }, d) {
  let lo = .03, hi = .16; for (let n = 0; n < 13; n++) { const r = (lo + hi) / 2, y = MID[1] + d[1] * r, z = MID[2] + d[2] * r - axis(y); if (y < HEAD && Math.hypot(d[0] * r, z) < R(Math.atan2(z, d[0]), y)) lo = r; else hi = r; } return lo;
}
const known = new WeakMap(), of = (form) => { let r = known.get(form); if (!r) { const top = Array.from({ length: 24 }, (_, i) => form(i / 24 * TAU, HEAD - .0004)[2]).reduce((p, z) => p + z / 24, 0), axis = (v) => lerp(AXIS(v), top, ss(.16, .225, v)); known.set(form, r = { r: radii(form, axis), axis }); } return r; };
/** Carries a point near one skull to the same place near another: sideways on the face, away from the middle of the skull above it, where hair also gets a hair's breadth more room. */
function reseat(old, now) {
  const A = of(old), N = of(now), e = [0, 0, 0];
  return (x, y, z, o) => {
    const low = Math.max(y, .024), front = ss(-.03, .05, z), v = y > 0 && y < HEAD ? lerp(y, FACE(y), front) : y, v2 = Math.max(v, .024), z1 = A.axis(low), z2 = N.axis(v2), a = Math.atan2(z - z1, x), r = Math.hypot(x, z - z1), up = ss(.135, .175, y), d = up < 1 ? (N.r(a, v2) - A.r(a, low)) * ss(0, .03, r) : 0;
    o[0] = Math.cos(a) * (r + d); o[1] = v; o[2] = z2 + Math.sin(a) * (r + d); if (up <= 0) return o;
    e[0] = x - MID[0]; e[1] = y - MID[1]; e[2] = z - MID[2]; const l = Math.hypot(...e); for (let c = 0; c < 3; c++) e[c] /= l;
    const was = reach(A, e), q = l + reach(N, e) - was + .0022 * ss(.0006, .0020, l - was); for (let c = 0; c < 3; c++) o[c] = lerp(o[c], MID[c] + e[c] * q, up); return o;
  };
}
