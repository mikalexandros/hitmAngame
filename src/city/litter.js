// WHAT THE WIND AND THE WATER DO ON THE PAVEMENT. Newspaper that lies still and then slides off, paper bags that tumble, cups
// that roll in their own small arc, leaves and a plastic bag going round in an eddy, a lost balloon, and things that drip.
// All of it is a pure function of the clock; only the tug of a passing bus is this player's own.
import * as THREE from 'three';
import { AVE, CURB, isRoad } from '../layout.js';
import { Builder, mix, ring, rng } from '../kit.js';
import { PAL } from '../style.js';
import { gust, startWind } from './wind.js';
import { HYDRANTS } from './props.js';

const PI = Math.PI, H = PI / 2, TAU = PI * 2;
const clamp01 = (v) => Math.max(0, Math.min(1, v)), ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }, lerp = (a, b, t) => a + (b - a) * t;
const part = (t, P, o = 0) => { const u = t / P + o; return u - Math.floor(u); };

// Pages and paper bags: [centre x, z, reach in x, reach in z, seconds a lap]; all on pavement.
const PAGES = [[-17.6, -62, 1.8, 4, 48], [-11.6, -34, 1.6, 9, 80], [-10.9, 44, 1.5, 11, 90], [-11.8, -104, 1.6, 8, 72], [-19.5, -103.6, 1.6, 2.6, 60], [10.6, -44, 1.6, 9, 75], [10.4, -112, 1.6, 8, 90], [16, 57, 1.8, 5, 60], [28.8, 108, 1.7, 5, 72], [35.6, 131, 1.6, 6, 80], [14.4, 129, 1.2, 5, 60], [-11.2, 122, 1.6, 9, 96], [10.4, 190, 1.5, 9, 80], [15.4, 97, 1.2, 4, 48]];
const SACKS = [[-12.4, -74, 1.2, 3, 60], [12.2, -30, 1.1, 3, 72], [-12.6, 70, 1.2, 4, 80], [11.8, 118, 1.2, 4, 60], [25.2, 118, 1.4, 3, 75], [-12.2, 176, 1.2, 4, 90], [12, -178, 1.1, 4, 72]];
// Where a cup has come to lie (the point it rolls round), and where leaves gather: [x, z, radius].
const CUPS = [[-12.9, -57.5], [-13.1, 28.4], [12.8, -71.2], [12.9, 41.8], [26.6, 126.4], [-12.8, 103.7], [12.7, 164.4], [-13, -186.3], [31.5, 114.2]];
const EDDIES = [[-13.6, -88.4, .75], [13.3, -92.3, .7], [-13.5, 91.5, .7], [13.2, 70.6, .75], [22.6, 131.4, .85], [-13.5, 166.8, .7], [13.3, 151.6, .7], [-21.2, -96.3, .85]];

export function litter(ctx) {
  startWind(ctx);
  const o = new THREE.Object3D(); o.rotation.order = 'YXZ'; const NONE = new THREE.Matrix4().makeScale(0, 0, 0);
  const many = (b, n, name, moves = true) => { const m = new THREE.InstancedMesh(b.geometry(), ctx.paintMat, n); m.name = name; m.frustumCulled = false; m.castShadow = moves; m.receiveShadow = true; m.visible = false; if (moves) m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ctx.scene.add(m); return m; };
  const put = (m, i, x, y, z, rx, ry, rz, s = 1) => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.setScalar(s); o.updateMatrix(); m.setMatrixAt(i, o.matrix); };

  // ---------------------------------------------------------------- shapes
  const page = new Builder(); {
    const b = page, N = 5, W = .21, Z = (i) => -.3 + .6 * i / N, Y = (i) => .012 + .055 * (i / N) ** 3 + .05 * (1 - i / N) ** 4;
    const strip = (i, x0, x1, f0, f1, d, dir) => { const y = (f) => lerp(Y(i), Y(i + 1), f) + d, z = (f) => lerp(Z(i), Z(i + 1), f); b.quad([x0, y(f0), z(f0)], [x1, y(f0), z(f0)], [x1, y(f1), z(f1)], [x0, y(f1), z(f1)], [0, dir, 0]); };
    for (let i = 0; i < N; i++) {
      b.paint(PAL.bone); strip(i, -W, W, 0, 1, 0, 1); b.paint(PAL.bone, { k: .8 }); strip(i, -W, W, 0, 1, -.004, -1);
      if (i === 0) { b.paint(PAL.ink); strip(i, -W + .03, W - .03, .3, .85, .004, 1); } // headline
      else { b.paint(PAL.granite); strip(i, -W + .03, -.015, .08, i === 4 ? .5 : .9, .004, 1); if (i < 3) { b.paint(i === 1 ? PAL.slate : PAL.soot); strip(i, .015, W - .03, i === 1 ? .1 : 0, 1, .004, 1); } else { b.paint(PAL.granite); strip(i, .015, W - .03, .15, .8, .004, 1); } }
    }
  }
  const sack = new Builder(); { // a squashed paper bag, about 26 cm, centred on itself so that it can roll over
    const q = rng(61), S = [[.06, -.12], [.085, -.10], [.078, -.02], [.088, .05], [.062, .115], [.052, .125]];
    sack.paint(PAL.camel, { k: 1.05 }); sack.loft(S.map(([w, y]) => ring({ y, rx: w, rz: w * .62, n: 8 }).map(([x, h, z]) => [x * (.86 + q() * .3), h + (q() - .5) * .016, z * (.86 + q() * .3)])), { flat: true });
  }
  // A cup is part of a cone. It is drawn along +x from the tip of that cone, so it rolls round the tip without slipping.
  const TIP = .44, WIDE = .04, LEN = .11, SIN = WIDE / TIP, cup = new Builder();
  cup.at({ rz: -H }, () => { const r = (y) => y * SIN; cup.paint(PAL.cream); cup.lathe([[r(TIP - LEN), TIP - LEN], [r(TIP - .012), TIP - .012]], 9); cup.paint(PAL.red); cup.lathe([[r(TIP - .075) + .001, TIP - .075], [r(TIP - .045) + .001, TIP - .045]], 9); cup.paint(PAL.umber); cup.lathe([[r(TIP - .012), TIP - .012], [WIDE, TIP - .012], [WIDE, TIP], [WIDE * .8, TIP + .004]], 9); });
  const leaf = new Builder(); leaf.paint(PAL.white); leaf.face([[0, .004, -.05], [.028, .012, -.012], [.02, .010, .03], [0, .004, .055]], [0, 1, 0]); leaf.face([[0, .004, -.05], [-.028, .012, -.012], [-.02, .010, .03], [0, .004, .055]], [0, 1, 0]);
  leaf.paint(PAL.white, { k: .7 }); leaf.face([[0, .001, -.05], [.028, .009, -.012], [.02, .007, .03], [0, .001, .055]], [0, -1, 0]); leaf.face([[0, .001, -.05], [-.028, .009, -.012], [-.02, .007, .03], [0, .001, .055]], [0, -1, 0]);
  const film = new Builder(); { const q = rng(77); film.paint(mix(PAL.white, PAL.glassBlue, .25), { gloss: .35 }); film.loft([[.03, -.17], [.12, -.13], [.15, -.02], [.11, .08], [.07, .12], [.10, .17]].map(([w, y]) => ring({ y, rx: w, rz: w * .7, n: 9 }).map(([x, h, z], j) => [x * (.85 + q() * .3), h + (j % 2 ? .012 : -.012), z * (.85 + q() * .3)])), {}); }
  const globe = new Builder(); { const b = globe; b.paint(PAL.red, { gloss: .45, k: 1.05 }); b.ball({ r: .17, y: 1.66, sy: 1.16, seg: 14, rows: 9 }); b.lathe([[.026, 1.435], [.012, 1.455], [.02, 1.47]], 7); b.paint(PAL.cream); b.tube([[0, 0, 0], [.012, .4, .01], [-.010, .85, 0], [.006, 1.2, -.006], [0, 1.44, 0]], .004, 4); }
  const drop = new Builder(); drop.paint(mix(PAL.glassBlue, PAL.white, .4), { gloss: .8 }); drop.ball({ r: .011, sy: 1.7, seg: 6, rows: 5 });
  const pool = new Builder(); pool.paint(PAL.soot, { gloss: .9, k: .8 }); { const n = 14; pool.face(Array.from({ length: n }, (_, i) => { const a = i / n * TAU, r = .8 + .17 * Math.sin(a * 2 + .6) + .06 * Math.sin(a * 5); return [Math.cos(a) * r, 0, Math.sin(a) * r * .72]; }), [0, 1, 0]); }
  const wave = new Builder(); wave.paint(mix(PAL.slate, PAL.glassBlue, .5), { gloss: 1 }); for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, c = (i + 1) / 12 * TAU; wave.quad([Math.cos(a) * .9, 0, Math.sin(a) * .9], [Math.cos(c) * .9, 0, Math.sin(c) * .9], [Math.cos(c), 0, Math.sin(c)], [Math.cos(a), 0, Math.sin(a)], [0, 1, 0]); }

  // ---------------------------------------------------------------- who is there
  const pages = PAGES.map((a, i) => ({ a, e: i * 1.7, o: i * .37, i })), sacks = SACKS.map((a, i) => ({ a, e: i * 2.3 + .4, o: i * .41 + .2, i })), cups = CUPS.map(([x, z], i) => ({ x, z, e: i * 2.1, i }));
  const TONE = [PAL.rust, PAL.ochre, PAL.oxblood, PAL.umber, mix(PAL.rust, PAL.cab, .4)].map((h) => new THREE.Color(h)), PER = ctx.low ? 6 : 11, leaves = [], films = [];
  EDDIES.forEach(([x, z, r], j) => {
    const q = rng(510 + j), E = { x, z, r, P: [40, 48, 60][j % 3], o: q(), w: j % 2 ? 1 : -1, ok: true };
    for (let n = 0; n < PER; n++) leaves.push({ E, i: leaves.length, a: q() * TAU, r: .2 + .8 * Math.sqrt(q()), h: .10 + q() * .8, e: q() * 6, late: q() * .35, s: 1 + q() * .7, laps: 2 + Math.floor(q() * 2) });
    if (j % 4 === 1) films.push({ E, i: films.length, e: q() * 6 });
  });
  const ties = HYDRANTS.filter((_, i) => i % 6 === 2).map(([x, z, ry], i) => ({ x, z, ry, i, o: i * .43 }));
  // Drips: from the big cap of every third hydrant, and from the planks of the shed on 47th Street.
  const drips = HYDRANTS.filter((_, i) => i % 3 === 0).map(([x, z, ry], i) => ({ x: x + Math.sin(ry) * .30, z: z + Math.cos(ry) * .30, ry, from: .27, P: [2.4, 3.2, 4][i % 3], s: .19 }));
  for (const [x, P] of [[37.2, 2], [44.6, 4.8], [52.9, 3], [58.1, 6]]) drips.push({ x, z: -166.95, ry: 0, from: 2.98, P, s: .30 });
  drips.forEach((d, i) => { d.i = i; d.o = (i * .377) % 1; d.fall = Math.sqrt(2 * d.from / 9.8) / d.P; });

  const mPage = many(page, pages.length, 'papers'), mSack = many(sack, sacks.length, 'paperbags'), mCup = many(cup, cups.length, 'cups'), mLeaf = many(leaf, leaves.length, 'leaves'), mFilm = many(film, Math.max(1, films.length), 'plasticbag'), mGlobe = many(globe, Math.max(1, ties.length), 'balloon');
  const mDrop = many(drop, drips.length, 'drops'), mPool = many(pool, drips.length, 'puddles', false), mWave = many(wave, drips.length, 'ripples'), all = [mPage, mSack, mCup, mLeaf, mFilm, mGlobe, mDrop, mPool, mWave]; mDrop.castShadow = mWave.castShadow = false;
  leaves.forEach((l) => mLeaf.setColorAt(l.i, TONE[l.i % TONE.length])); drips.forEach((d) => put(mPool, d.i, d.x, CURB + .022, d.z, 0, d.ry + d.i, 0, d.s));

  // ---------------------------------------------------------------- paths, tried once everything in the street stands
  const at = (a, e, ph) => [a[0] + a[2] * Math.sin(ph * 2 + e), a[1] + a[3] * Math.sin(ph + e)], open = (x, z, r) => !isRoad(x, z) && !(x > AVE.x0 - .5 && x < AVE.x1 + .5) && ctx.collide.clear(x, z, r);
  function settle(p, r) { // shrinks a path until it runs clear of walls, bins and tables; tries beside it too; else the thing is left out
    const [x, z, u, v, P] = p.a;
    for (const [dx, dz] of [[0, 0], [1.2, 0], [-1.2, 0], [0, 2.5], [0, -2.5], [0, 5], [0, -5]]) for (let k = 1; k > .2; k *= .8) {
      const a = [x + dx, z + dz, u * k, v * k, P]; let ok = true; for (let i = 0; i < 64 && ok; i++) { const [X, Z] = at(a, p.e, i / 64 * TAU); ok = open(X, Z, r); }
      if (ok) { p.a = a; return true; }
    }
    return false;
  }
  function settleSpot(q, r) { for (const [dx, dz] of [[0, 0], [.6, 0], [-.6, 0], [0, 1], [0, -1], [.6, 1.8], [-.6, -1.8], [0, 3], [0, -3]]) if (open(q.x + dx, q.z + dz, r)) { q.x += dx; q.z += dz; return true; } return false; }

  /** The pull of what drives past: p.k rises beside something fast and dies away in a second or two. */
  const tug = (p, x, z, dt) => {
    let k = 0; const L = ctx.hazards; if (L) for (let i = 0; i < L.length; i++) { const h = L[i], v = Math.abs(h.v); if (!(v > 4)) continue; const dx = x - h.x, dz = z - h.z, d = Math.hypot(dx, dz) - (h.hl || 2) * .6; if (d < 7) k = Math.max(k, (1 - Math.max(0, d) / 7) * Math.min(1, v / 11) * Math.min(1.3, (h.hw || .9) + .1)); }
    p.k = (p.k || 0) + (Math.min(1, k) - (p.k || 0)) * Math.min(1, dt * (k > (p.k || 0) ? 5 : 1.1)); return p.k;
  };

  let frames = 0, ready = false; const gone = new Set();
  ctx.tick((t, dt, camera) => {
    if (frames < 2) { frames++; return; } // the city's one-off shadow map is drawn on the first frames
    if (!ready) {
      ready = true; for (const m of all) { m.visible = true; if (m !== mPool) for (let i = 0; i < m.count; i++) m.setMatrixAt(i, NONE); } // nothing shows before it has a place
      for (const p of pages) if (!settle(p, .62)) gone.add(p); for (const p of sacks) if (!settle(p, .42)) gone.add(p); for (const c of cups) if (!settleSpot(c, .5)) gone.add(c);
      for (const l of leaves) if (!l.E.done) { l.E.done = true; l.E.ok = settleSpot(l.E, l.E.r + .12); }
    }
    const c = camera.position, s = t % 60, near = (x, z, d) => Math.abs(x - c.x) < d && Math.abs(z - c.z) < d;
    for (const p of pages) {
      if (gone.has(p) || !near(p.a[0], p.a[1], 80)) continue;
      const e = p.e, u = part(t, p.a[4], p.o) * TAU, n = 4, ph = u - Math.sin(n * u + e) * .97 / n, go = (1 - .97 * Math.cos(n * u + e)) / 2, w = gust(p.a[0], p.a[1], t), g = go * go * (.55 + .45 * w), [x, z] = at(p.a, e, ph), k = tug(p, x, z, dt); // go: 0 lying still .. 1 full slide
      const lift = g * (.17 + .14 * w * w + .04 * Math.sin(s * TAU * 1.3 + e)) + k * (.28 + .08 * Math.sin(s * TAU * .9 + e)), tip = Math.min(1, g + k * .8);
      put(mPage, p.i, x + k * .12 * Math.sin(s * TAU * .4 + e), CURB + .012 + lift + Math.max(0, tip - g) * .06, z + k * .12, tip * .24 * Math.sin(s * TAU * 1.7 + e), e + ph * 3, tip * .22 * Math.sin(s * TAU * 1.1 + e * 2), 1.15);
    }
    for (const p of sacks) { // end over end in short runs, then it rests on its flat side
      if (gone.has(p) || !near(p.a[0], p.a[1], 60)) continue;
      const e = p.e, u = part(t, p.a[4], p.o) * TAU, n = 4, ph = u - Math.sin(n * u + e) / n, go = (1 - Math.cos(n * u + e)) / 2, [x, z] = at(p.a, e, ph), k = tug(p, x, z, dt), roll = n * u + e - Math.sin(n * u + e); // one and a half turns between two rests, always ending flat
      const turns = roll * 1.5 + H, y = .062 + .072 * Math.abs(Math.cos(turns)) + .02 * Math.abs(Math.sin(2 * turns)) + go * .05 * Math.abs(Math.sin(roll * 1.5)) + k * .16;
      put(mSack, p.i, x, CURB + .006 + y, z, turns, Math.atan2(2 * p.a[2] * Math.cos(ph * 2 + e), p.a[3] * Math.cos(ph + e)), 0);
    }
    for (const q of cups) {
      if (gone.has(q) || !near(q.x, q.z, 40)) continue;
      const w = gust(q.x, q.z, t), k = tug(q, q.x, q.z, dt), a = 1.25 * w + .10 * w * Math.sin(s * TAU * .7 + q.e) + .5 * k; // rolls with the gust, and back when it drops
      o.position.set(q.x, CURB + .008, q.z); o.rotation.set(-a / SIN, q.e + a, Math.asin(SIN), 'YZX'); o.scale.setScalar(1); o.updateMatrix(); mCup.setMatrixAt(q.i, o.matrix);
    }
    o.rotation.order = 'YXZ';
    for (const l of leaves) {
      const E = l.E; if (!E.ok || !near(E.x, E.z, 55)) continue;
      const u = part(t - l.late, E.P, E.o) * TAU, ph = u - Math.sin(u), go = (1 - Math.cos(u)) / 2, g = go * go * go, a = l.a + E.w * ph * l.laps, r = E.r * l.r * (1 - .35 * g), quick = s * TAU + l.e;
      put(mLeaf, l.i, E.x + Math.cos(a) * r, CURB + .010 + .03 * l.s * Math.min(1, g * 6) + g * l.h * (.8 + .2 * Math.sin(quick * .7)), E.z + Math.sin(a) * r, g * 1.1 * Math.sin(quick * 1.3), l.e - a, g * 1.2 * Math.sin(quick * .9 + 1), l.s);
    }
    for (const f of films) { // full of air one moment, empty on the ground the next
      const E = f.E; if (!E.ok) continue;
      const u = part(t, E.P, E.o) * TAU, ph = u - Math.sin(u), go = (1 - Math.cos(u)) / 2, g = go * go, a = f.e + E.w * ph * 3, r = E.r * .55, quick = s * TAU + f.e, fill = .35 + .65 * ss(.05, .5, g);
      o.position.set(E.x + Math.cos(a) * r, CURB + .06 + .15 * ss(0, .3, g) + g * (1.0 + .35 * Math.sin(quick * .2)), E.z + Math.sin(a) * r); o.rotation.set(lerp(H, .5 * Math.sin(quick * .35), ss(0, .4, g)), -a, .5 * g * Math.sin(quick * .3 + 2)); o.scale.set(1, 1, fill); o.updateMatrix(); mFilm.setMatrixAt(f.i, o.matrix);
    }
    for (const b of ties) { // tied to a hydrant; now and then the knot gives way
      const v = part(t, 240, b.o) * 240, w = gust(b.x, b.z, t), quick = s * TAU, fly = Math.max(0, v - 160); if (v > 236) { mGlobe.setMatrixAt(b.i, NONE); continue; }
      const lean = (.10 + .30 * w) * (1 - ss(0, 2, fly) * .8), rise = fly * 1.5 * ss(0, 1.5, fly), road = b.x < 0 ? 1 : -1; // it climbs over the avenue, where nothing hangs
      put(mGlobe, b.i, b.x + road * 6 * ss(0, 14, fly) + .5 * ss(0, 6, fly) * Math.sin(fly * .5), CURB + .92 + rise, b.z + fly * .5, lean + .05 * w * Math.sin(quick * .55 + b.i), 0, .06 * Math.sin(quick * .35 + b.i * 2) - .05 * w, fly > 50 ? 1 - ss(50, 76, fly) * .6 : ss(0, 3, v));
    }
    for (const d of drips) {
      if (!near(d.x, d.z, 40)) continue; const u = part(t, d.P, d.o), hang = 1 - d.fall, top = CURB + d.from;
      // It swells, lets go, falls, and a ring runs out over the puddle.
      if (u < hang) put(mDrop, d.i, d.x, top - .010 * ss(.3, 1, u / hang), d.z, 0, 0, 0, .25 + .75 * u / hang); else { const f = (u - hang) * d.P; put(mDrop, d.i, d.x, Math.max(CURB + .03, top - .01 - 4.9 * f * f), d.z, 0, 0, 0); }
      const r = u * d.P / .9; if (r < 1) put(mWave, d.i, d.x, CURB + .027, d.z, 0, 0, 0, d.s * (.08 + .52 * Math.sqrt(r))); else mWave.setMatrixAt(d.i, NONE);
    }
    for (const m of all) if (m !== mPool) m.instanceMatrix.needsUpdate = true;
  });
}
