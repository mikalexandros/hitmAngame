// STREET LIFE. Steam, rubbish on the kerb, a news stand, a shoe-shine, bikes, roadworks. Pigeons live in birds.js, loose litter in litter.js.
// Models are drawn in their own frame: y = 0 is the ground, +z faces the people walking past.
import * as THREE from 'three';
import { AVE, BUILDINGS, CURB, LANES, RECRUIT, STREETS, TKTS, crossZ, groundY, isRoad } from '../layout.js';
import { Builder, FONT, mix, ring, rng } from '../kit.js';
import { GLSL_COMMON, PAL, U } from '../style.js';
import { CROSS_HALF, LIDS, SUBWAYS, footCrossings } from './ground.js';
import { FURNITURE, PERCHES, RACKS, STACKS, VENTS } from './props.js';
import { Soft, WIND, WIND_GLSL } from './wind.js';
import { pigeons } from './birds.js';
import { litter } from './litter.js';

const PI = Math.PI, H = PI / 2, TAU = PI * 2;
const ORANGE = mix(PAL.red, PAL.cab, .42), CARD = PAL.camel;
const css = (h) => '#' + h.toString(16).padStart(6, '0');
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const street = (n) => STREETS.find((s) => s.n === n);

// Groups who stand about (paths.js): [x, z, clear radius].
const STANDERS = [
  [-26.6, -124.2, 1.5], [-22.4, -123.7, 1], [-18.6, -124.3, 1.5], [-17.4, -57, 1.5], [-17.7, -64.2, 1.2], [-15.7, -49.5, 1.1], [-18.4, -67.2, 1.5], [16.2, 62.5, 1.8], [15.2, 54.5, 1.1], [17.8, 67.4, 1.1],
  [14.6, 47.5, 1.1], [27.6, 102, 1.5], [30.2, 112, 1], [33.3, 124, 1.8], [37.5, 140, 1], [17.6, 149.8, 1.5], [23.4, 149.6, 1.8], [27.3, 149.8, 1], [39, 190, 1.1], [42.2, 206, 1.1], [50, 190, 1.5], [15, 186, 1],
  [15, 204, .7], [-34.2, -118, 1], [-53, -200, 1], [14.15, -24, 1.1], [14.15, -52, 1.6], [14.15, -97, 1.1], [-14.35, 31, 1.1], [14.15, -139, .7],
];

export function build(ctx) {
  // ---------------------------------------------------------------- where things may stand (same rules as props.js)
  const taken = [...FURNITURE, ...STANDERS.map(([x, z, r]) => ({ x, z, r }))];
  const keep = [[TKTS.x0 - 1.5, TKTS.zBack - 1.5, TKTS.x1 + 1.5, TKTS.zFront + 1.5], [RECRUIT.x0 - .8, RECRUIT.z0 - .8, RECRUIT.x1 + .8, RECRUIT.z1 + .8], ...SUBWAYS.map((s) => [s.x - 1.1, s.z0 - 1.5, s.x + 1.1, s.z1 + 1.5])];
  const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = clamp01(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
  function free(x, z, r) {
    if (isRoad(x, z)) return false;
    for (const [, line, half] of LANES) for (let i = 0; i < line.length - 1; i++) if (segDist(x, z, line[i], line[i + 1]) < half + r - .06) return false;
    for (const s of STREETS) {
      for (const cz of crossZ(s)) if (Math.abs(z - cz) < 1.5 + r - .06) return false;
      if (Math.abs(z - s.z) < s.half && footCrossings(s).some((c) => Math.abs(x - c) < CROSS_HALF + r + .15)) return false;
    }
    for (const k of keep) if (x + r > k[0] && x - r < k[2] && z + r > k[1] && z - r < k[3]) return false;
    for (const { poly } of Object.values(BUILDINGS)) {
      let d = -1e9; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); d = Math.max(d, ((x - a[0]) * -(b[1] - a[1]) + (z - a[1]) * (b[0] - a[0])) / l); }
      if (d < r) return false;
    }
    return !taken.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + r);
  }

  /** The same question asked of everything solid, walls and parked cars included. */
  const roomy = (x, z, w, d, ry = 0, pad = .04) => !ctx.collide.clearBox || ctx.collide.clearBox(x, z, w, d, ry, pad);
  const softs = new Soft(ctx, 'softstreet'), soft = (b, draw, weight) => softs.draw(b.M, draw, weight);

  const groups = new Map();
  const area = (x, z) => { const k = `${Math.max(0, Math.min(6, Math.floor((z + 280) / 80)))}${x < -34 ? 'w' : x > 34 ? 'e' : 'c'}`; let b = groups.get(k); if (!b) groups.set(k, b = new Builder()); return b; };
  const stand = (x, z, ry, draw) => { const b = area(x, z); b.push({ x, y: groundY(x, z), z, ry }); draw(b); b.pop(); };
  /** Spot in front of building wall w, u metres along it and off metres out, turned to face the street. */
  const atWall = (id, w, u, off) => { const P = BUILDINGS[id].poly, a = P[w], c = P[(w + 1) % P.length], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l; return [a[0] + dx / l * u + nx * off, a[1] + dz / l * u + nz * off, Math.atan2(nx, nz)]; };
  const KERB = { w: [-7.6, -H], e: [6.6, H] };

  // ---------------------------------------------------------------- rubbish: tied sacks and flattened cartons
  let seed = 71;
  /** Soft tied sack: slumped belly, gathered neck, ears of plastic above the knot. */
  const bag = (b, r, tint = 1) => {
    const q = rng(seed++), ph = q() * 6, S = [[.66, 0], [1, .16], [1.03, .42], [.84, .74], [.42, 1.0], [.12, 1.12], [.27, 1.3], [.2, 1.36]];
    b.paint(PAL.ink, { gloss: .34, k: tint });
    b.loft(S.map(([w, y], i) => ring({ y: y * r * .9, rx: w * r, rz: w * r * .92, n: 9 }).map(([x, yy, z], j) => { const k = i < 5 ? .93 + q() * .16 + .05 * Math.sin(j * 2.1 + ph) : .8 + (j % 2) * .45; return [x * k, yy, z * k]; })));
  };
  const cartons = (b, w = .82, h = .62, n = 4) => { // a tied bundle, standing on edge
    for (let i = 0; i < n; i++) { b.paint(i % 2 ? CARD : PAL.sand, { k: 1.05 - i * .06 }); b.box({ w: w - (i * 7 % 3) * .05, h: h - (i * 5 % 3) * .04, d: .06, x: (i % 2) * .02, z: (i - (n - 1) / 2) * .066, ch: .01 }); }
    b.paint(PAL.cream); b.box({ w: .03, h: h + .02, d: n * .066 + .03, x: -w * .24, y: -.005 }); b.box({ w: .03, h: h + .02, d: n * .066 + .03, x: w * .24, y: -.005 });
  };
  // Four along the kerb, three small ones in the gaps before them, three on top; each just touches its neighbours. Cartons lean on the end sack.
  const HEAP = [[-1.12, -.2, 0, .36], [-.36, -.2, 0, .38], [.42, -.2, 0, .38], [1.14, -.2, 0, .32], [-.74, .32, 0, .27], [.03, .34, 0, .26], [.80, .32, 0, .25], [.03, -.17, .33, .31], [-.74, -.17, .31, .31], [.78, -.17, .30, .28]];
  function heap(x, z, ry, flip) {
    const s = flip ? -1 : 1, off = .14 * s, box = (Z) => [x + off * Math.cos(ry), Z - off * Math.sin(ry), 3.34, 1.2, ry], at = [0, .6, -.6, 1.2, -1.2, 1.8, -1.8].find((o) => free(x, z + o, 1.4) && roomy(...box(z + o)));
    if (at === undefined) return; z += at; taken.push({ x, z, r: 1.6 });
    stand(x, z, ry, (b) => b.at({ sx: s, sy: 1, sz: 1 }, () => {
      HEAP.forEach(([u, v, y, r], i) => { if (flip && i === 9) return; b.at({ x: u, y, z: v, ry: i * 1.3, rz: ((i * 5) % 7 - 3) * .05, rx: ((i * 3) % 5 - 2) * .05 }, () => bag(b, r, i % 3 ? 1.15 : 1.7)); });
      b.at({ x: 1.64, ry: H, rx: -.17, y: .02 }, () => cartons(b)); b.at({ x: 1.29, z: .37, ry: -.06, rx: -.24, y: .02 }, () => cartons(b, .40, .42, 3));
    }));
    ctx.collide.box(...box(z));
  }
  for (const z of [-182, -129.5, 58, 112.6]) heap(KERB.w[0], z, KERB.w[1], z > 0);
  for (const z of [-123.8, 41, 94.6, 120]) heap(KERB.e[0], z, KERB.e[1], z > 60);
  // Side streets are tight: sacks go out in single file along the kerb.
  for (const [n, sd, x0, k] of [[46, 1, -54, 6], [46, -1, 40, 6], [45, -1, -29, 5], [45, 1, 36, 6], [44, -1, -34, 5], [43, 1, -31, 6], [42, -1, -36, 6], [42, 1, -31, 6]]) {
    const s = street(n), big = n === 42 ? .4 : .27, z = s.z + sd * (s.road + (n === 42 ? .6 : .3)), q = rng(seed++);
    for (let i = 0; i < k; i++) {
      const x = x0 + i * big * 1.85, r = big * (.74 + q() * .14); if (!free(x, z, big * .9) || !ctx.collide.clear(x, z, big * .88)) continue; // side by side, not into each other
      stand(x, z, q() * 6, (b) => bag(b, r, i % 3 ? 1.15 : 1.7)); ctx.collide.circle(x, z, big * .92);
    }
  }

  // ---------------------------------------------------------------- delivery at the corner shops: crates, open cellar, hatches, standpipes
  /** Slatted crate; fruit = hex of what is heaped in it. */
  const crate = (b, y, fruit) => {
    b.paint(PAL.sand, { k: 1.05 }); for (const x of [-.27, .27]) for (const z of [-.19, .19]) b.box({ w: .05, h: .32, d: .05, x, y, z });
    for (const [dy, k] of [[.02, .92], [.17, 1.08]]) { b.paint(PAL.sand, { k }); for (const z of [-.215, .215]) b.box({ w: .6, h: .115, d: .02, y: y + dy, z }); for (const x of [-.3, .3]) b.box({ w: .02, h: .115, d: .43, x, y: y + dy }); }
    b.paint(PAL.umber, { k: .7 }); b.quad([-.28, y + .2, -.2], [.28, y + .2, -.2], [.28, y + .2, .2], [-.28, y + .2, .2], [0, 1, 0]);
    if (fruit) for (let i = 0; i < 6; i++) { b.paint(fruit, { k: .9 + (i % 3) * .12 }); b.ball({ r: .098, x: -.18 + (i % 3) * .18, y: y + .28 + (i % 2) * .03, z: i < 3 ? -.09 : .1, seg: 7, rows: 4 }); }
  };
  const crates = (id, u, n, fruit) => { const [x, z, ry] = atWall(id, 1, u, .66); if (!free(x, z, .36) || !roomy(x, z, .66, .5, ry, .02)) return; taken.push({ x, z, r: .36 }); stand(x, z, ry, (b) => { for (let i = 0; i < n; i++) b.at({ ry: [.06, -.09, .04, -.05][i % 4], x: [0, .02, -.02][i % 3] }, () => crate(b, i * .335, i === n - 1 ? fruit : null)); }); ctx.collide.box(x, z, .66, .5, ry); };
  crates('w46a', 11.6, 3, PAL.red); crates('w46a', 12.4, 2, mix(PAL.red, PAL.cab, .5)); crates('w46a', 13.2, 4, null); crates('w46c', 3.6, 2, PAL.cab); crates('w46c', 4.4, 3, PAL.copper); crates('w46c', 7.4, 4, PAL.red);

  const hatch = (b, open) => {
    b.paint(PAL.granite, { k: .75 }); b.box({ w: 1.7, h: .03, d: 1.16, ch: .01 });
    if (!open) {
      for (const s of [-1, 1]) { b.paint(PAL.steel, { gloss: .3, k: s > 0 ? .82 : .92 }); b.box({ w: .76, h: .035, d: 1.0, x: s * .395, y: .02, ch: .012 }); b.paint(PAL.slate, { gloss: .2 }); for (let i = 0; i < 3; i++) b.box({ w: .6, h: .012, d: .05, x: s * .395, y: .053, z: -.28 + i * .28 }); }
      return;
    }
    b.paint(PAL.ink, { k: .5 }); b.quad([-.74, .042, -.48], [.74, .042, -.48], [.74, .042, .48], [-.74, .042, .48], [0, 1, 0]);
    b.paint(PAL.concrete, { k: .5 }); for (let i = 0; i < 3; i++) { b.paint(PAL.concrete, { k: .6 - i * .19 }); b.quad([-.72 + i * .24, .054, -.46], [-.52 + i * .24, .054, -.46], [-.52 + i * .24, .054, .46], [-.72 + i * .24, .054, .46], [0, 1, 0]); }
    for (const s of [-1, 1]) { // leaves thrown up, yellow inside so nobody walks in
      b.at({ x: s * .8, y: .03, rz: -s * .1 }, () => { b.paint(PAL.steel, { gloss: .3, k: .85 }); b.box({ w: .035, h: .8, d: 1.0, x: s * .02, ch: .01 }); b.paint(PAL.cab); b.box({ w: .02, h: .74, d: .94, x: -s * .01, y: .03 }); });
    }
    b.paint(PAL.cab); b.tube([[-.84, .74, .46], [0, .7, .46], [.84, .74, .46]], .02, 5);
  };
  for (const [id, u, open] of [['w46a', 17.4, true], ['astor', 21, false], ['paramount', 47, false], ['marriott', 21, false], ['w46b', 3.2, false]]) {
    const [x, z, ry] = atWall(id, 1, u, .8); if (!roomy(x, z, open ? 1.8 : 1.7, 1.16, ry, 0)) continue; stand(x, z, ry, (b) => hatch(b, open)); if (open) { ctx.collide.box(x, z, 1.8, 1.1, ry); taken.push({ x, z, r: .9 }); }
  }

  /** Two-mouthed fire department connection. */
  const standpipe = (b) => {
    b.paint(PAL.cab); b.lathe([[.17, 0], [.17, .05], [.09, .08], [.085, .5], [.13, .54], [.13, .6]], 10); b.ball({ r: .15, y: .68, seg: 10, rows: 6 });
    for (const s of [-1, 1]) b.at({ y: .69, ry: s * .62, rx: H - .12 }, () => { b.paint(PAL.cab, { k: .9 }); b.lathe([[.085, .05], [.085, .22], [.115, .24], [.115, .3]], 10); b.paint(PAL.red); b.lathe([[.1, .295], [.1, .34], [.04, .37], [.035, .41]], 10); });
  };
  for (const [id, u] of [['astor', 12.4], ['paramount', 22.2], ['ts3', 25], ['marriott', 38.3]]) { const [x, z, ry] = atWall(id, 1, u, .5); if (!free(x, z, .22) || !ctx.collide.clear(x, z, .24)) continue; stand(x, z, ry, standpipe); ctx.collide.circle(x, z, .24); taken.push({ x, z, r: .4 }); }

  // ---------------------------------------------------------------- delivery bicycles on the racks
  const bike = (b, hex, box) => {
    const T = (p, q, r = .024) => b.tube([[p[0], p[1], p[2] || 0], [q[0], q[1], q[2] || 0]], r, 5), R = [-.54, .35], F = [.58, .35], B = [-.04, .33], S = [-.22, .84], N = [.38, .86];
    for (const [cx, cy] of [R, F]) {
      b.paint(PAL.ink); b.tube(Array.from({ length: 13 }, (_, i) => [cx + Math.cos(i / 12 * TAU) * .325, cy + Math.sin(i / 12 * TAU) * .325, 0]), .032, 4, { capStart: false, capEnd: false });
      b.paint(PAL.steel, { gloss: .3 }); for (let i = 0; i < 4; i++) { const a = i / 4 * PI + .3; b.tube([[cx - Math.cos(a) * .3, cy - Math.sin(a) * .3, 0], [cx + Math.cos(a) * .3, cy + Math.sin(a) * .3, 0]], .006, 3, { capStart: false, capEnd: false }); } b.at({ x: cx, y: cy, rx: H }, () => b.cyl({ r: .04, h: .1, y: -.05, seg: 7 }));
    }
    b.paint(hex, { gloss: .15 }); T(B, S, .028); T(B, N, .032); T(S, N, .028); T(R, B); T(R, S, .018); T(N, F); T(N, [.35, 1.0]);
    b.paint(PAL.ink); b.tube([[.26, 1.06, .27], [.38, 1.02, .16], [.36, 1.0, 0], [.38, 1.02, -.16], [.26, 1.06, -.27]], .018, 5); b.box({ w: .27, h: .06, d: .14, x: -.25, y: .9, ch: .025 }); b.box({ w: .04, h: .08, d: .04, x: -.23, y: .83 });
    b.paint(PAL.steel, { gloss: .3 }); b.at({ x: B[0], y: B[1], z: .05, rx: H }, () => b.cyl({ r: .1, h: .015, seg: 10 })); b.box({ w: .5, h: .02, d: .16, x: -.56, y: .73 });
    if (box) { b.paint(box, { gloss: .1 }); b.box({ w: .44, h: .4, d: .42, x: -.6, y: .75, ch: .04 }); b.paint(PAL.white); b.box({ w: .45, h: .05, d: .43, x: -.6, y: .98, ch: .01 }); }
    else { b.paint(PAL.steel, { k: .8 }); for (const y of [.8, .92, 1.04]) { b.box({ w: .36, h: .02, d: .02, x: .66, y, z: .17 }); b.box({ w: .36, h: .02, d: .02, x: .66, y, z: -.17 }); b.box({ w: .02, h: .02, d: .36, x: .48, y }); b.box({ w: .02, h: .02, d: .36, x: .84, y }); } b.box({ w: .36, h: .02, d: .34, x: .66, y: .78 }); b.paint(PAL.bone); b.box({ w: .26, h: .24, d: .22, x: .66, y: .8, ch: .03 }); }
  };
  const LOOK = [[PAL.red, PAL.red], [PAL.bottle, null], [PAL.denim, PAL.cab], [PAL.cab, null], [PAL.oxblood, PAL.bottle], [PAL.copper, null]];
  RACKS.forEach(([x, z, ry], i) => {
    // Bikes lean in on the hoops (at x -1.95, -.65, .65, 1.95) with their boxes in the gaps between. On a rack of three the middle one leans out on its own kickstand.
    stand(x, z, ry, (b) => [[-.7, .17], [.75, -.17], ...(i % 2 ? [[1.9, .17]] : [])].forEach(([u, v], j) => {
      const [c, box] = LOOK[(i * 2 + j) % LOOK.length], out = v < 0 && i % 2 === 1;
      b.at({ x: u, z: v, rx: out ? .1 : -.1, ry: v > 0 ? 0 : PI }, () => { bike(b, c, box); if (out) { b.paint(PAL.steel, { gloss: .3 }); b.tube([[-.06, .31, .03], [-.14, .036, .24]], .012, 5); } });
    }));
    const e = i % 2 ? .5 : 0; ctx.collide.box(x + Math.cos(ry) * e / 2, z - Math.sin(ry) * e / 2, 4.7 + e, .75, ry); // the third bike sticks out past the last hoop
  });

  // ---------------------------------------------------------------- news stand on the corner of 46th
  const awning = (b, x0, x1, n, y0, z0, y1, z1, drop, A, B) => {
    const w = (x1 - x0) / n, out = [0, z1 - z0, y0 - y1];
    for (let i = 0; i < n; i++) {
      const a = x0 + i * w, c = a + w; b.paint(i % 2 ? B : A); b.quad([a, y0, z0], [c, y0, z0], [c, y1, z1], [a, y1, z1], out);
      soft(b, (q) => { // scalloped edge, which flaps
        q.paint(i % 2 ? B : A); q.face([[a, y1, z1], [c, y1, z1], [c, y1 - drop * .7, z1], [(a + c) / 2, y1 - drop, z1], [a, y1 - drop * .7, z1]], [0, 0, 1]);
        q.paint(PAL.umber); q.face([[a, y1, z1 - .015], [c, y1, z1 - .015], [c, y1 - drop * .7, z1 - .015], [(a + c) / 2, y1 - drop, z1 - .015], [a, y1 - drop * .7, z1 - .015]], [0, 0, -1]);
      }, (x, y) => [0, Math.max(0, y1 - y) * .15, x * 3]);
      b.paint(PAL.umber); b.quad([a, y0 - .02, z0], [c, y0 - .02, z0], [c, y1 - .02, z1 - .015], [a, y1 - .02, z1 - .015], [0, -1, -.3]);
    }
  };
  const COVERS = [PAL.red, PAL.cream, PAL.denim, PAL.cab, PAL.bottle, PAL.bone, PAL.oxblood, PAL.copper, PAL.ochre, PAL.navy, PAL.white];
  const newsArt = ctx.decals.art('newsstand', 620, 110, (g, w, h) => { g.fillStyle = css(PAL.red); g.fillRect(0, 0, w, h); g.strokeStyle = css(PAL.cream); g.lineWidth = 5; g.strokeRect(9, 9, w - 18, h - 18); g.fillStyle = css(PAL.cream); g.font = `800 74px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('NEWSPAPERS', w / 2, h * .54, w - 50); });
  const kiosk = (b) => {
    const G = mix(PAL.bottle, PAL.copper, .2);
    b.paint(PAL.soot); b.box({ w: 3.06, h: .16, d: 1.74, z: .15, ch: .02 });
    b.paint(G); b.box({ w: 3, h: 2.32, d: .08, y: .14, z: -.66, ch: .015 }); for (const s of [-1, 1]) { b.box({ w: .08, h: 2.32, d: 1.26, x: s * 1.46, y: .14, z: -.05, ch: .015 }); b.box({ w: .13, h: 2.32, d: .13, x: s * 1.45, y: .14, z: .58, ch: .025 }); }
    b.paint(G, { k: .8 }); b.box({ w: 2.84, h: .8, d: .5, y: .14, z: .35, ch: .02 });
    b.paint(PAL.lamp, { glow: .5, k: .75 }); b.rect(-1.42, .5, 1.42, 2.4, -.61);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 8; i++) { const x = -1.2 + i * .343, y = 1.12 + r * .5; b.paint(COVERS[(i * 3 + r * 4) % 11], { k: .85, glow: .12 }); b.rect(x - .13, y, x + .13, y + .37, -.57); }
    b.paint(PAL.umber); for (const y of [1.07, 1.57]) b.box({ w: 2.8, h: .04, d: .14, y, z: -.55 });
    // Sloping rack across the front, three rows of blank covers, each with one bold shape.
    const S = (v, o = 0) => [.14 + .92 * v + o * .33, 1.0 - .33 * v + o * .94], q = (x0, x1, v0, v1, o) => { const a = S(v0, o), c = S(v1, o); b.quad([x0, a[0], a[1]], [x1, a[0], a[1]], [x1, c[0], c[1]], [x0, c[0], c[1]], [0, .33, .94]); };
    b.paint(PAL.umber); q(-1.4, 1.4, 0, 1, 0); for (const s of [-1, 1]) b.face([[s * 1.4, .14, .5], [s * 1.4, .14, 1.0], [s * 1.4, 1.06, .67], [s * 1.4, 1.06, .5]], [s, 0, 0]); b.quad([-1.4, 1.06, .5], [1.4, 1.06, .5], [1.4, 1.06, .67], [-1.4, 1.06, .67], [0, 1, 0]);
    for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) {
      const x = -1.2 + i * .3, v = .03 + r * .325, k = (i * 5 + r * 3) % 11, c = COVERS[k], d = COVERS[(k + 4) % 11]; b.paint(c); q(x - .125, x + .125, v, v + .29, .012); b.paint(d);
      if ((i + r) % 3 === 0) q(x - .09, x + .09, v + .04, v + .14, .018); else if ((i + r) % 3 === 1) q(x - .03, x + .1, v + .05, v + .24, .018); else q(x - .1, x + .02, v + .03, v + .18, .018);
    }
    [[-1.0, .2], [-.52, .13], [.42, .24], [.92, .16]].forEach(([x, h], i) => { b.paint(PAL.bone, { k: .96 }); b.box({ w: .36, h, d: .25, x, y: .94, z: .34, ch: .01 }); b.paint(PAL.ink); const y = .944 + h; b.quad([x - .14, y, .27], [x + .14, y, .27], [x + .14, y, .32], [x - .14, y, .32], [0, 1, 0]); b.paint(PAL.granite); b.quad([x - .14, y, .35], [x + (i % 2 ? .02 : -.03), y, .35], [x + (i % 2 ? .02 : -.03), y, .44], [x - .14, y, .44], [0, 1, 0]); });
    b.paint(G, { k: 1.1 }); b.box({ w: 3.34, h: .14, d: 1.62, y: 2.44, z: -.02, ch: .04 }); b.paint(G, { k: .85 }); b.box({ w: 2.8, h: .16, d: 1.1, y: 2.58, z: -.1, ch: .06 });
    b.paint(PAL.red); b.box({ w: 2.72, h: .52, d: .08, y: 2.56, z: .7, ch: .015 }); b.push({ y: 2.82, z: .748 }); ctx.decals.place(b.M.clone(), 2.6, .46, newsArt); b.pop();
    awning(b, -1.6, 1.6, 11, 2.46, .8, 2.2, 1.34, .24, PAL.red, PAL.cream);
    for (const x of [-.9, 0, .9]) { b.paint(PAL.soot); b.box({ w: .02, h: .16, d: .02, x, y: 2.2, z: .72 }); b.paint(PAL.lamp, { glow: 1.6 }); b.ball({ r: .075, x, y: 2.14, z: .72, seg: 8, rows: 5 }); }
  };
  { const x = 6.8, z = -65.2; if (free(x, z, 1.55) && roomy(x + .12, z, 3.15, 1.8, H)) { stand(x, z, H, kiosk); PERCHES.push([[x - .2, CURB + 2.74, z + .8, .4], [x - .35, CURB + 2.74, z - .1, -2.6], [x - .15, CURB + 2.74, z - .9, 1.4]]); ctx.collide.box(x + .12, z, 3.15, 1.8, H); taken.push({ x, z, r: 1.7 }); } }

  // ---------------------------------------------------------------- shoe-shine stand: two thrones on a step under a striped top
  const shine = (b) => {
    b.paint(PAL.umber); b.box({ w: 2.1, h: .1, d: 1.1, ch: .02 }); b.paint(PAL.oxblood); b.box({ w: 2.0, h: .42, d: .82, y: .08, z: -.1, ch: .03 }); b.paint(PAL.ochre, { gloss: .35 }); b.box({ w: 2.03, h: .05, d: .85, y: .45, z: -.1, ch: .012 });
    for (const s of [-1, 1]) b.at({ x: s * .5, y: .5, z: -.16 }, () => {
      b.paint(PAL.umber, { k: .85 }); for (const x of [-.3, .3]) { b.box({ w: .06, h: .66, d: .06, x, z: .22, ch: .012 }); b.box({ w: .07, h: 1.18, d: .07, x, z: -.24, ch: .015 }); b.box({ w: .1, h: .06, d: .52, x, y: .64, z: 0, ch: .02 }); }
      b.paint(PAL.bottle, { gloss: .15 }); b.box({ w: .56, h: .14, d: .5, y: .34, z: .0, ch: .045 }); b.box({ w: .54, h: .66, d: .12, y: .5, z: -.21, ch: .045 }); b.paint(PAL.umber); b.box({ w: .68, h: .1, d: .1, y: 1.15, z: -.24, ch: .035 });
      b.paint(PAL.ochre, { gloss: .45 }); for (const x of [-.13, .13]) { b.box({ w: .05, h: .16, d: .05, x, y: -.02, z: .4 }); b.box({ w: .1, h: .04, d: .27, x, y: .13, z: .43, ch: .012 }); } // brass footrests
    });
    b.paint(PAL.sand); b.box({ w: .42, h: .26, d: .26, x: 0, y: .1, z: .44, ch: .02 }); b.paint(PAL.soot); b.box({ w: .12, h: .04, d: .24, y: .36, z: .44, ch: .01 });
    for (const [x, c] of [[-.62, PAL.ink], [-.5, PAL.oxblood], [.6, PAL.rust]]) { b.paint(c, { gloss: .3 }); b.cyl({ r: .045, h: .04, x, y: .1, z: .46, seg: 8 }); }
    b.paint(PAL.ochre, { gloss: .3 }); for (const x of [-.98, .98]) for (const z of [-.5, .42]) b.cyl({ r: .025, h: z < 0 ? 2.62 : 2.36, x, y: .08, z, seg: 6 });
    awning(b, -1.12, 1.12, 9, 2.72, -.56, 2.42, .56, .22, PAL.bottle, PAL.cream); b.paint(PAL.umber); for (const x of [-1.12, 1.12]) b.face([[x, 2.70, -.56], [x, 2.42, -.56], [x, 2.40, .54]], [Math.sign(x), 0, 0]);
  };
  { const x = -7.55, z = -53.6; if (free(x, z, 1.15) && roomy(x, z, 2.15, 1.15, -H)) { stand(x, z, -H, shine); ctx.collide.box(x, z, 2.15, 1.15, -H); taken.push({ x, z, r: 1.2 }); } }

  // ---------------------------------------------------------------- roadworks round the smoking manhole on 46th Street
  const stripes = (b, w, y, h) => { // one board, slanting orange on white, both sides
    b.paint(PAL.white); b.box({ w, h, d: .04, y, ch: .006 }); b.paint(ORANGE); const n = Math.round(w / .42), p = w / n;
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const a = -w / 2 + i * p; b.face([[a + .01, y + .005, s * .026], [a + p * .5, y + .005, s * .026], [a + p - .01, y + h - .005, s * .026], [a + p * .5, y + h - .005, s * .026]], [0, 0, s]); }
  };
  const barrier = (b) => {
    for (const y of [.42, .78, 1.14]) stripes(b, 2.5, y, .24); b.paint(PAL.steel, { k: .8 }); for (const x of [-1.05, 1.05]) { b.box({ w: .07, h: 1.42, d: .07, x, y: .06, z: -.06 }); b.box({ w: .1, h: .07, d: 1.1, x, ch: .012 }); }
    for (const x of [-1.05, 1.05]) { b.paint(PAL.soot); b.box({ w: .15, h: .07, d: .12, x, y: 1.47 }); b.paint(PAL.cab, { glow: 1.7 }); b.at({ x, y: 1.63, rx: H }, () => b.cyl({ r: .1, h: .1, y: -.05, seg: 10, ch: .02 })); }
  };
  const barrel = (b) => {
    b.paint(PAL.soot); b.lathe([[.37, 0], [.37, .07], [.3, .1]], 12); const Y = [.09, .3, .47, .64, .81, 1.0], r = (y) => .3 - .06 * y;
    for (let i = 0; i < 5; i++) { b.paint(i % 2 ? PAL.white : ORANGE); b.loft([ring({ y: Y[i], rx: r(Y[i]), n: 12 }), ring({ y: Y[i + 1], rx: r(Y[i + 1]), n: 12 })], { capStart: false, capEnd: i === 4 }); }
    b.paint(ORANGE, { k: .85 }); b.box({ w: .22, h: .1, d: .05, y: 1.0, ch: .02 });
  };
  const cone = (b) => {
    b.paint(ORANGE, { k: .85 }); b.box({ w: .42, h: .05, d: .42, ch: .015 }); const r = (y) => .17 - .185 * y;
    [[.04, .3, ORANGE], [.3, .5, PAL.white], [.5, .76, ORANGE]].forEach(([a, c, h], i) => { b.paint(h); b.loft([ring({ y: a, rx: r(a), n: 10 }), ring({ y: c, rx: r(c), n: 10 })], { capStart: false, capEnd: i === 2 }); });
  };
  {
    const X0 = 28.4, X1 = 35.7, Z0 = -84.3, Z1 = -77.7, at = (x, z, ry, m) => stand(x, z, ry, m);
    at(X0, -82.6, -H, barrier); at(X0 + .1, -79.6, -H - .08, barrier); at(X1, -81, H + .05, barrier);
    for (const [x, z] of [[X0, Z1], [30.8, Z1 + .1], [33.3, Z1 - .05], [X1, Z1], [X1, -83.6]]) at(x, z, x, barrel);
    for (const [x, z] of [[29.6, Z1 + .2], [32, Z1], [34.5, Z1 + .15], [X1 + .1, -79.1], [30.1, -80.4], [33.9, -80.3]]) at(x, z, x * 2, cone);
    // Barrier tape between the barrels along the south side; it bellies and shivers.
    { const P = [X0, 30.8, 33.3, X1], dz = [0, .1, -.05, 0], N = 10, b = area(32, -80); b.push({ x: 0 }); for (let k = 0; k < 3; k++) soft(b, (q) => {
      const p = (i) => { const f = i / N; return [P[k] + (P[k + 1] - P[k]) * f, 1.055 - .11 * 4 * f * (1 - f), Z1 + dz[k] + (dz[k + 1] - dz[k]) * f]; };
      for (let i = 0; i < N; i++) for (const s of [1, -1]) { const A = p(i), B = p(i + 1); q.paint(i % 2 ? PAL.white : ORANGE, { k: s > 0 ? 1 : .8 }); q.quad([A[0], A[1] - .035, A[2] + s * .002], [B[0], B[1] - .035, B[2] + s * .002], [B[0], B[1] + .035, B[2] + s * .002], [A[0], A[1] + .035, A[2] + s * .002], [0, 0, s]); }
    }, (x) => { const f = clamp01((x - P[k]) / (P[k + 1] - P[k])), h = 4 * f * (1 - f); return [.07 * h, .035 * h, x * 2.2]; }); b.pop(); }
    const b = area(32, -80); // trench, spoil, a steel plate and a stack of pipe
    b.paint(PAL.soot); b.quad([29.7, .012, -83.8], [33.6, .012, -83.9], [33.5, .012, -81.7], [29.8, .012, -81.6], [0, 1, 0]); b.paint(PAL.ink, { k: .5 }); b.quad([29.95, .02, -83.6], [33.35, .02, -83.65], [33.3, .02, -81.95], [30, .02, -81.85], [0, 1, 0]);
    b.paint(PAL.steel, { gloss: .3, k: .8 }); b.box({ w: 1.2, h: .04, d: 2.6, x: 31.3, y: .02, z: -82.7, ch: .012 });
    const q = rng(9); for (const [x, z, r, h] of [[34.4, -82.9, 1, .8], [34.5, -81.6, .7, .45]]) { b.paint(PAL.sand, { k: .72 }); b.loft([[1, 0], [.8, .32], [.48, .74], [.16, 1]].map(([w, y]) => ring({ x, y: y * h + .005, z, rx: w * r, n: 9 }).map((p) => [p[0] + (q() - .5) * .16 * r, p[1], p[2] + (q() - .5) * .16 * r])), { flat: true, capStart: false }); }
    b.paint(PAL.denim); for (const [y, z] of [[.13, -81.0], [.13, -80.72], [.36, -80.86]]) b.at({ x: 31.9, y, z, rz: H }, () => b.lathe([[.09, -1.1], [.13, -1.1], [.13, 1.1], [.09, 1.1], [.085, .7]], 10));
    ctx.collide.box((X0 + X1) / 2, (Z0 + Z1) / 2, X1 - X0 + .7, Z1 - Z0 + .7);
  }

  // ---------------------------------------------------------------- subway gratings let into the kerb strip
  const GRATES = [[6.75, -97.4], [-7.6, 34.1]];
  for (const [x, z] of GRATES) {
    const b = area(x, z), W = .58, L = 1.8, y = CURB, f = (x0, z0, x1, z1, h) => b.quad([x + x0, y + h, z + z0], [x + x1, y + h, z + z0], [x + x1, y + h, z + z1], [x + x0, y + h, z + z1], [0, 1, 0]);
    b.paint(PAL.granite, { k: .8 }); f(-W, -L, W, L, .018); b.paint(PAL.ink, { k: .7 }); f(-W + .07, -L + .07, W - .07, L - .07, .024);
    b.paint(PAL.steel, { gloss: .3, k: .72 }); for (let i = 1; i < 5; i++) { const o = -W + .07 + (2 * W - .14) * i / 5; f(o - .022, -L + .07, o + .022, L - .07, .030); } for (const o of [-.9, 0, .9]) f(-W + .07, o - .035, W - .07, o + .035, .034);
  }

  for (const [k, b] of groups) ctx.add('street-' + k, b, { cast: true });

  softs.done(); if (LIDS.tick) ctx.tick(LIDS.tick);
  steam(ctx, GRATES); pigeons(ctx); litter(ctx);
}

// ---------------------------------------------------------------------------------------------------------
// STEAM. Each plume is one card turned to the viewer; the shader paints a chain of scalloped puffs on it, two flat tones each.

function steam(ctx, grates) {
  const L = AVE.lanes, plumes = []; // [x, y, z, height, radius at the mouth, radius at the top, drift east, fades out when the eye is nearer than]
  for (const [x, z, top] of STACKS) plumes.push([x, top - .38, z, 9, .36, 1.75, 4.6, .9]);
  // Manhole lids, same positions as ground.js.
  for (const [x, z, h] of [[-2.1, 2.2, 6.2], [L[0] + .1, -50, 5.4], [L[2] + .1, -126, 5.8], [L[2] + .1, 113, 5.6], [-34, -.6, 5], [32, -79.3, 6]]) plumes.push([x, .03, z, h, .3, 1.25, 2.7, 3.4]);
  for (const [x, y, z, h, r0, r1] of VENTS) plumes.push([x, y, z, h, r0, r1, h * .45, .8]);
  for (const [x, z] of grates) for (const o of [-.95, .95]) plumes.push([x, CURB + .04, z + o, 3 + o * .4, .42, .95, 1.5, 3.2]);

  const pos = [], aQ = [], aA = [], aB = [], idx = [];
  plumes.forEach(([x, y, z, h, r0, r1, w, near], i) => {
    const seed = (i * .618034) % 1, life = [12, 10, 15, 9][i % 4]; // seconds; each divides the hour uS wraps at
    for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(x, y, z); aQ.push(u, v); aA.push(h, r0, r1, w); aB.push(seed, life, near); }
    const k = i * 4; idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  });
  const g = new THREE.BufferGeometry(), A = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
  A('position', pos, 3); A('aQ', aQ, 2); A('aA', aA, 4); A('aB', aB, 3); g.setIndex(idx);

  const uS = { value: 0 }, NS = STREETS.length;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...U, ...WIND, uS }, defines: { NP: ctx.low ? 7 : 11 },
    vertexShader: `attribute vec2 aQ; attribute vec4 aA; attribute vec3 aB; uniform vec3 uSunDir; uniform float uS;
${WIND_GLSL}varying vec2 vQ; varying vec3 vW; flat varying vec4 vA; flat varying vec4 vB; varying float vFade;
void main(){
  vec2 c=cameraPosition.xz-position.xz; float d=max(length(c),.01); c/=d; vec3 R=vec3(c.y,0.,-c.x);
  vQ=vec2(aQ.x*(aA.w+aA.z*1.5+.2),aQ.y*(aA.x+aA.z*1.6)); vW=position+R*vQ.x+vec3(0.,vQ.y,0.);
  // A gust lays the plume over and presses it down: down the avenue between the walls, across it in the side streets.
  float g=windAt(position.xz); vec2 D=aA.w*mix(vec2(.60-.40*g,.20+.72*g),vec2(.60+.36*g,.20*g),step(14.,abs(position.x)));
  vA=vec4(aA.x*(1.-.16*g),aA.yzw); vB=vec4(aB.x,aB.y,dot(D,R.xz),dot(R,uSunDir)); vFade=smoothstep(aB.z*.3,aB.z,d);
  vFade*=.80+.20*sin(uS*.15707963+aB.x*17.)*sin(uS*.26179939+aB.x*31.); // each breathes in its own time
  gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
    fragmentShader: `varying vec2 vQ; varying vec3 vW; flat varying vec4 vA; flat varying vec4 vB; varying float vFade; uniform float uS;
${GLSL_COMMON}
void main(){
  if(vFade<.01) discard;
  vec2 q=vQ; float px=length(vec2(dFdx(q.x),dFdy(q.y)))+1e-4;
  float su=vW.z-vW.x*uSunDir.z/uSunDir.x, sun=0.;
  for(int i=0;i<${NS};i++) sun=max(sun,smoothstep(uSlabs[i].x-.4,uSlabs[i].x+.8,su)*(1.-smoothstep(uSlabs[i].y-.8,uSlabs[i].y+.4,su)));
  vec2 L=normalize(vec2(vB.w*1.2+.001,.8));
  vec3 lo=mix(vec3(.19,.22,.33),vec3(.36,.26,.30),sun), hi=mix(vec3(.42,.42,.54),vec3(.78,.50,.40),sun);
  vec3 C=vec3(0.); float A=0.;
  for(int i=0;i<NP;i++){
    float fi=float(i), p=fract(fi/float(NP)+uS/vB.y+vB.x), hs=pHash(vec2(fi*1.7+.31,vB.x*9.1+.73));
    float r=mix(vA.y,vA.z,pow(p,.75))*(.78+.44*hs), ero=smoothstep(.60,1.,p);
    float y=vA.x*(1.-pow(1.-p,1.5))+vA.y*.5;
    float x=vB.z*(p*p*.7+p*.3)+(sin(fi*2.4+vB.x*6.283)*.45+.16*sin(uS*.5235988+fi*1.9))*r*smoothstep(0.,.25,p);
    vec2 d=q-vec2(x,y); float l=length(d); if(l>r*1.35) continue;
    float a=atan(d.y,d.x+1e-5);
    float rr=r*(.84+.20*abs(sin(a*2.5+hs*6.283+uS*.1745329*(hs>.5?1.:-1.)))+(pNoise(q*2.6+fi*7.3)-.5)*.16);
    float e=l/rr, soft=max(mix(.55,.90,ero),px*1.5/rr);
    float m=(1.-smoothstep(1.-soft,1.,e))*(1.-ero)*smoothstep(0.,.05,p); if(m<.002) continue;
    float li=dot(d/rr,L);
    vec3 pc=mix(lo,hi,smoothstep(-.55,.75,li+(pNoise(q*vec2(2.1,2.6)+fi*3.1)-.5)*.20));
    pc+=vec3(.35,.15,.08)*sun*smoothstep(.40,.95,e)*smoothstep(.30,.52,li);
    C=pc*m+C*(1.-m); A=m+A*(1.-m);
  }
  float al=A*vFade*(.88-.34*smoothstep(.25,1.,q.y/vA.x))*smoothstep(0.,.35,q.y);
  if(al<.01) discard;
  gl_FragColor=vec4(aerial(C/max(A,.001),vW),al); }`,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.name = 'steam'; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = false; ctx.scene.add(mesh);
  ctx.tick((t) => { uS.value = ((t % 3600) + 3600) % 3600; });
}
