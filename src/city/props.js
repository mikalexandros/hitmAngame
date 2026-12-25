// STREET FURNITURE. Signals, signs, lamps, carts, tables, trees, stairs down to the subway.
// Each model is one function drawn in its own frame: y = 0 is the ground, +z faces the people using it.
import {
  AVE, AVE_GO, BOUNDS, BUILDINGS, CURB, CYCLE, KERB_STRIPS, LANES, PLAZAS, RECRUIT, SLOPE, STATUES, STREETS, TKTS, WALK, crossZ, groundY, isRoad,
} from '../layout.js';
import { Builder, FONT, mix, ring, rng } from '../kit.js';
import { PAL } from '../style.js';
import { plantBeds } from './planters.js';
import { CROSS_HALF, STAIR_HALF, SUBWAYS, footCrossings } from './ground.js';
import { Soft } from './wind.js';

const PI = Math.PI, H = PI / 2;
const IRON = mix(PAL.soot, PAL.bottle, .3), POLE = mix(PAL.slate, PAL.soot, .35), GREEN = mix(PAL.bottle, PAL.copper, .18), CREAM = PAL.cream;
const css = (h) => '#' + h.toString(16).padStart(6, '0');

/** Everything stood in the street so far, {x, z, r}. Filled by build(); streetlife.js reads it to keep clear. */
export const FURNITURE = [];
/** Bicycle racks, [x, z, ry]. streetlife.js leans the delivery bikes on them. */
export const RACKS = [];
/** Chimneys over side-street manholes: [x, z, height of the mouth above the road]. streetlife.js adds the steam. */
export const STACK_TOP = 3.42;
export const STACKS = [[46, -47, 4.2], [43, 66, -4.2], [44, -42, 4.2], [45, -19.5, -4.2], [47, 19, 4.2]].map(([n, x, o]) => [x, STREETS.find((s) => s.n === n).z + o, STACK_TOP]);

/** Where the carts let off steam: [x, y, z, height, radius at the mouth, radius at the top]. Filled by build(); streetlife.js draws it. */
export const VENTS = [];
/** Fire hydrants that stand in the street, [x, z, ry]. Some of them drip (streetlife.js). */
export const HYDRANTS = [];
/** Good places for a bird to sit: groups of [x, y, z, heading], y = the very top of what it stands on. */
export const PERCHES = [];

export function build(ctx) {
  // ---------------------------------------------------------------- one Builder per ~80 m of avenue or side street
  const groups = new Map();
  const area = (x, z) => {
    const k = `${Math.max(0, Math.min(6, Math.floor((z + 280) / 80)))}${x < -34 ? 'w' : x > 34 ? 'e' : 'c'}`;
    let b = groups.get(k); if (!b) groups.set(k, b = new Builder()); return b;
  };
  /** Stand a model in the street; draw(b) works in its local frame. */
  const stand = (x, z, ry, draw) => { const b = area(x, z); b.push({ x, y: groundY(x, z), z, ry }); draw(b); b.pop(); };
  // What the wind moves: canopies, valances, bare branches, a pretzel on its hook.
  const softs = new Soft(ctx, 'soft'), soft = (b, draw, weight) => softs.draw(b.M, draw, weight);
  /** Printed art on something being modelled: t is relative to the current frame of b. */
  const stick = (b, t, w, h, art, o) => { b.push(t); const m = b.M.clone(); b.pop(); ctx.decals.place(m, w, h, art, o); };

  // ---------------------------------------------------------------- where things may stand
  const taken = FURNITURE; taken.length = VENTS.length = HYDRANTS.length = PERCHES.length = RACKS.length = 0;
  for (const s of SUBWAYS) ctx.collide.box(s.x, (s.z0 + s.z1) / 2 + s.dir * .09, 2 * STAIR_HALF + .36, s.z1 - s.z0 + .2); // the stairs themselves are drawn further down
  /** Nothing solid within a turned box. */
  const roomy = (x, z, w, d, ry = 0, pad = .05) => !ctx.collide.clearBox || ctx.collide.clearBox(x, z, w, d, ry, pad);
  taken.push({ x: STATUES.duffy.x, z: STATUES.duffy.z, r: 3 }, { x: STATUES.cohan.x, z: STATUES.cohan.z, r: 3 });
  for (const [x, z] of STACKS) taken.push({ x, z, r: .7 });
  // Along the south face of the 47th Street block. Posts miss the shop door at x 35.9 to 38.4 and the pier plinths, which come out to z -168.75.
  const SHED = { x0: 32.8, x1: 62.8, zKerb: -165.38, zWall: -168.62 };
  const keep = [
    [TKTS.x0 - 1.5, TKTS.zBack - 1.5, TKTS.x1 + 1.5, TKTS.zFront + 1.5], [RECRUIT.x0 - .8, RECRUIT.z0 - .8, RECRUIT.x1 + .8, RECRUIT.z1 + .8],
    [SHED.x0 - 2.5, SHED.zWall - .3, SHED.x1 + 2.5, SHED.zKerb + .4], ...SUBWAYS.map((s) => [s.x - 1.1, s.z0 - 1.5, s.x + 1.1, s.z1 + 1.5]),
  ];
  const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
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

  // ---------------------------------------------------------------- shared shapes
  const disc = (b, x, y, r, z, n = 10) => b.face(Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * PI * 2) * r, y + Math.sin(i / n * PI * 2) * r, z]), [0, 0, 1]);
  const hoop = (b, r, y0, y1, t = .012, seg = 10) => b.loft([[r, y0], [r + t, y0], [r + t, y1], [r, y1], [r, y0]].map(([q, y]) => ring({ y, rx: q, n: seg })), { capStart: false, capEnd: false });
  const wheel = (b, x, z, r, w = .07) => b.at({ x, y: r, z, rx: H }, () => { b.paint(PAL.ink); b.cyl({ r, h: w, y: -w / 2, seg: 14, ch: .015 }); b.paint(PAL.steel, { gloss: .3 }); b.cyl({ r: r * .58, h: w + .02, y: -w / 2 - .01, seg: 10 }); });
  /** Flat bar between two points of the xy plane, facing +z. */
  const bar = (b, x0, y0, x1, y1, w, z) => { const l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / l * w / 2, ny = (x1 - x0) / l * w / 2; b.face([[x0 + nx, y0 + ny, z], [x0 - nx, y0 - ny, z], [x1 - nx, y1 - ny, z], [x1 + nx, y1 + ny, z]], [0, 0, 1]); };

  // ---------------------------------------------------------------- printed signs
  const plate = (key, text, bg, w = 380, h = 96) => ctx.decals.art('street:' + key, w, h, (g) => {
    g.fillStyle = css(bg); g.fillRect(0, 0, w, h); g.strokeStyle = css(PAL.white); g.lineWidth = 4; g.strokeRect(7, 7, w - 14, h - 14);
    g.fillStyle = css(PAL.white); g.font = `800 ${Math.round(h * .66)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h * .54, w - 40);
  });
  const oneWay = (left) => ctx.decals.art('oneway:' + left, 360, 120, (g, w, h) => {
    g.fillStyle = css(PAL.ink); g.fillRect(0, 0, w, h); g.save(); if (!left) { g.translate(w, 0); g.scale(-1, 1); }
    g.fillStyle = css(PAL.white); g.beginPath(); g.moveTo(14, h / 2); g.lineTo(92, 12); g.lineTo(92, 32); g.lineTo(w - 14, 32); g.lineTo(w - 14, h - 32); g.lineTo(92, h - 32); g.lineTo(92, h - 12); g.closePath(); g.fill(); g.restore();
    g.fillStyle = css(PAL.ink); g.font = `800 46px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ONE WAY', w / 2 + (left ? 26 : -26), h * .53, 230);
  });
  const SIGN = PAL.bottle;
  /** Double-sided blade. front/back are decal art. */
  function blade(b, t, w, h, front, back = front, hex = SIGN) {
    b.at(t, () => {
      b.paint(hex); b.box({ w: w + .03, h: h + .03, d: .024, y: -h / 2 - .015 });
      b.paint(POLE); b.box({ w: .09, h: .05, d: .06, x: -w / 2 + .05, y: h / 2 });
      stick(b, { z: .018 }, w, h, front); stick(b, { z: -.018, ry: PI }, w, h, back);
    });
  }

  // ---------------------------------------------------------------- traffic signals
  const LIT = Object.fromEntries(['aG', 'aY', 'aR', 'cG', 'cY', 'cR', 'aWalk', 'aHand', 'cWalk', 'cHand'].map((k) => [k, new Builder()]));
  const HOUSE = PAL.cab, LENS = { R: PAL.red, Y: PAL.cab, G: mix(PAL.copper, PAL.bottle, .12) };
  const lit = (b, key, draw) => { const L = LIT[key]; L.pushM(b.M.clone()); draw(L); L.pop(); };
  /** Three-lamp head, y = 0 at its foot. set 'a' = 7th Avenue, 'c' = the cross street. */
  function head(b, t, set) {
    b.at(t, () => {
      ['G', 'Y', 'R'].forEach((c, i) => {
        const y = .23 + i * .45;
        // Each lamp is a fat round drum, stacked like cooking pots.
        b.paint(HOUSE); b.at({ y, rx: H }, () => b.lathe([[.17, -.17], [.235, -.1], [.24, .07], [.215, .1]], 12));
        b.paint(LENS[c], { k: .16, gloss: .3 }); disc(b, 0, y, .172, .108, 12);
        lit(b, set + c, (L) => { L.paint(LENS[c], { glow: c === 'G' ? 3 : 2.1 }); disc(L, 0, y, .165, .118, 14); });
        // Tunnel visor, open underneath.
        const n = 6, p = (j, r, z) => { const a = (-20 + 220 * j / n) * PI / 180; return [Math.cos(a) * r, y + Math.sin(a) * r, z]; };
        for (let j = 0; j < n; j++) {
          const m = p(j + .5, 1, 0), out = [m[0], m[1] - y, 0], z1 = (q) => .37 - .11 * (1 - Math.sin(((-20 + 220 * q / n) * PI) / 180));
          b.paint(HOUSE, { k: .84 }); b.quad(p(j, .2, .09), p(j + 1, .2, .09), p(j + 1, .2, z1(j + 1)), p(j, .2, z1(j)), out);
          b.paint(PAL.ink); b.quad(p(j, .192, .09), p(j + 1, .192, .09), p(j + 1, .192, z1(j + 1)), p(j, .192, z1(j)), [-out[0], -out[1], 0]);
        }
      });
      b.paint(HOUSE, { k: .78 }); b.box({ w: .2, h: 1.3, d: .1, y: .03, z: -.14, ch: .02 }); b.box({ w: .24, h: .07, d: .2, y: 1.345, ch: .02 }); b.box({ w: .2, h: .06, d: .18, y: -.05, ch: .015 });
    });
  }
  const walkingMan = (L) => {
    const z = .094; L.paint(PAL.white, { glow: 1.7 }); disc(L, .006, .118, .027, z, 8);
    L.face([[-.034, .078, z], [-.02, -.02, z], [.026, -.02, z], [.034, .078, z]], [0, 0, 1]);
    bar(L, .012, -.016, .046, -.075, .027, z); bar(L, .046, -.068, .05, -.138, .024, z); // leading leg
    bar(L, -.006, -.016, -.026, -.08, .027, z); bar(L, -.024, -.074, -.066, -.132, .024, z); // trailing leg
    bar(L, .028, .068, .062, .02, .018, z); bar(L, .058, .024, .09, .034, .016, z); bar(L, -.03, .068, -.06, .016, .018, z); bar(L, -.06, .022, -.078, -.018, .016, z);
  };
  const raisedHand = (L) => {
    const z = .094; L.paint(mix(PAL.red, PAL.cab, .38), { glow: 1.9 });
    L.face([[-.058, .02, z], [-.052, -.075, z], [-.026, -.125, z], [.034, -.125, z], [.058, -.07, z], [.058, .02, z]], [0, 0, 1]);
    [[-.046, .092], [-.0155, .125], [.0155, .118], [.046, .085]].forEach(([x, y]) => bar(L, x, .024, x, y, .023, z));
    bar(L, .056, -.05, .1, .02, .026, z);
  };
  function pedHead(b, t, set) {
    b.at({ ...t, s: 1.2 }, () => {
      b.paint(HOUSE, { k: .92 }); b.box({ w: .42, h: .42, d: .17, y: -.21, ch: .03 }); b.paint(PAL.ink, { gloss: .15 }); b.rect(-.17, -.17, .17, .17, .088);
      b.paint(HOUSE, { k: .8 }); b.box({ w: .42, h: .02, d: .15, y: .195, z: .15 }); for (const x of [-.2, .2]) b.box({ w: .02, h: .3, d: .13, x, y: -.09, z: .14 });
      lit(b, set + 'Walk', walkingMan); lit(b, set + 'Hand', raisedHand);
    });
  }
  // sx, sz = which way the middle of the avenue lies in x, and which side of the street in z.
  function signal(s, sx, sz) {
    const x = sx > 0 ? AVE.x0 - 1.1 : AVE.x1 + 1.1, z = s.z + sz * ((s.road + s.half) / 2 + 2.2);
    const east = s.n % 2 === 0, both = s.n === 42, arm = sz > 0 ? 5.1 : 3;
    stand(x, z, 0, (b) => {
      b.paint(POLE, { k: .8 }); b.lathe([[.31, 0], [.31, .14], [.24, .22], [.21, .72], [.25, .78], [.15, .9]], 8, { flat: true });
      b.paint(POLE); b.lathe([[.135, .85], [.12, 3], [.1, 6.5], [.15, 6.53], [.15, 6.64], [.03, 6.86]], 8);
      b.tube([[0, 5.35, 0], [sx * arm * .12, 5.62, 0], [sx * arm * .4, 5.88, 0], [sx * (arm + .25), 6, 0]], (t) => .085 - .03 * t, 6);
      b.tube([[0, 6.42, 0], [sx * arm * .72, 5.99, 0]], .02, 4);
      b.box({ w: .28, h: .2, d: .28, y: 5.25, ch: .03 });
      b.box({ w: .09, h: .18, d: .09, x: sx * arm, y: 5.79 });
      head(b, { x: sx * arm, y: 4.41, ry: PI }, 'a');
      // Cross-street head on the shaft, looking at the traffic it stops.
      b.paint(POLE); for (const y of [3.3, 4.2]) b.box({ w: .08, h: .06, d: .3, y, z: sz * .19 });
      head(b, { y: 3.16, z: sz * .43, ry: both ? sx * H : east ? -H : H }, 'c');
      // Pedestrian heads: one across the avenue, one across the side street.
      b.paint(POLE); b.box({ w: .07, h: .06, d: .24, y: 2.6, z: -sz * .16 }); b.box({ w: .24, h: .06, d: .07, x: -sx * .16, y: 2.6 });
      pedHead(b, { x: sx * .02, y: 2.62, z: -sz * .44, ry: sx * H }, 'a'); pedHead(b, { x: -sx * .44, y: 2.62, ry: sz > 0 ? PI : 0 }, 'c');
      b.paint(HOUSE); b.box({ w: .15, h: .24, d: .15, x: sx * .13, y: 1, ch: .03 }); // push button
      // Street names big enough to read from across the avenue.
      const st = plate('W' + s.n, `W ${s.n} St`, SIGN), av = plate('7Av', '7 Av', SIGN, 300);
      if (sx * sz < 0) {
        blade(b, { x: -sx * .84, y: 4.6, ry: sx > 0 ? PI : 0 }, 1.42, .36, st);
        blade(b, { y: 5, z: sz * .7, ry: sz > 0 ? -H : H }, 1.12, .36, av);
        if (s.n === 45) { blade(b, { y: 5.42, z: sz * .9, ry: sz > 0 ? -H : H }, 1.42, .36, plate('Bway', 'Broadway', SIGN)); b.paint(POLE); b.box({ w: .05, h: .04, d: .16, y: 5.46, z: sz * .13 }); } // clear of the junction box, on its own stub
      } else {
        // An arrow on a face turned to +z points right (left = false) for +x.
        if (!both) blade(b, { x: -sx * .7, y: 4.62 }, 1.14, .38, oneWay(!east), oneWay(east), PAL.ink);
        blade(b, { y: 5.04, z: sz * .7, ry: H }, 1.14, .38, oneWay(true), oneWay(false), PAL.ink);
      }
    });
    ctx.collide.circle(x, z, .28); taken.push({ x, z, r: .5 }); PERCHES.push([[x + sx * arm * .9, CURB + 6.03, z, sz * .3], [x + sx * arm * .8, CURB + 6.015, z, PI - sz * .2]]);
  }
  for (const s of STREETS) for (const sx of [1, -1]) for (const sz of [1, -1]) signal(s, sx, sz);

  // ---------------------------------------------------------------- models for the kerb
  const M = {
    lamp(b) {
      const cup = (x) => b.at(x, () => {
        b.paint(IRON); b.lathe([[.05, .3], [.09, .2], [.13, .17], [.29, .05], [.31, -.01], [.28, -.05]], 12); b.paint(PAL.lamp, { glow: 1.35 }); b.lathe([[.255, -.045], [.24, -.12], [.15, -.21], [.03, -.24]], 12);
      });
      b.paint(IRON, { k: .85 }); b.lathe([[.36, 0], [.36, .16], [.27, .25], [.235, .92], [.29, 1], [.29, 1.08], [.17, 1.2]], 8, { flat: true });
      b.paint(IRON); b.lathe([[.145, 1.18], [.125, 3.1], [.175, 3.16], [.175, 3.3], [.12, 3.38], [.08, 8.5], [.12, 8.56], [.12, 8.66], [.03, 8.95]], 8);
      b.tube([[0, 7.7, 0], [0, 8.75, -.22], [0, 9.14, -.75], [0, 9.22, -1.5], [0, 9.08, -2.15]], (t) => .07 - .018 * t, 6); cup({ y: 8.78, z: -2.2, s: 1.18 });
      b.tube([[0, 4.7, 0], [0, 5.25, .14], [0, 5.42, .5], [0, 5.3, .92]], (t) => .055 - .012 * t, 6); cup({ y: 5.03, z: .96 });
    },
    hydrant(b) { // squat and stout, red under a silver bonnet
      const body = mix(PAL.red, PAL.oxblood, .12); b.push({ s: 1.12 }); b.paint(body);
      b.lathe([[.225, 0], [.225, .06], [.165, .08], [.155, .43], [.2, .46], [.2, .52], [.175, .54]], 12);
      b.paint(PAL.steel, { gloss: .2, k: 1.1 }); b.lathe([[.185, .54], [.18, .6], [.125, .7], [.05, .74], [.05, .82], [.015, .83]], 12);
      for (const [x, z, rx, rz, r] of [[.14, 0, 0, -H, .068], [-.14, 0, 0, H, .068], [0, .14, H, 0, .092]]) b.at({ x, y: .34, z, rx, rz }, () => { b.paint(body, { k: .85 }); b.cyl({ r: r * .85, h: .06, seg: 8 }); b.paint(PAL.steel, { gloss: .2 }); b.cyl({ r, h: .07, y: .05, seg: 8, ch: .014 }); b.cyl({ r: .025, h: .03, y: .118, seg: 5 }); });
      b.pop();
    },
    bin(b) { // broad straps, fat rim, and more rubbish than it was built for
      b.paint(PAL.ink); b.lathe([[.27, .07], [.335, .82]], 12);
      b.paint(GREEN); const n = 14, y0 = .03, y1 = .92, r0 = .29, r1 = .38;
      for (let i = 0; i < n; i++) b.at({ ry: i / n * PI * 2 }, () => { b.quad([-.026, y0, r0], [.026, y0, r0], [.034, y1, r1], [-.034, y1, r1], [0, 0, 1]); b.quad([-.026, y0, r0 - .006], [.026, y0, r0 - .006], [.034, y1, r1 - .006], [-.034, y1, r1 - .006], [0, 0, -1]); });
      hoop(b, .285, 0, .1, .03, 14); hoop(b, .335, .46, .53, .02, 14); hoop(b, .37, .89, .98, .04, 14);
      const lump = (x, y, z, r, k, hex) => { b.paint(hex, { k }); b.ball({ r, x, y, z, sy: .8, seg: 6, rows: 4 }); };
      lump(-.1, .92, .08, .2, 1, PAL.bone); lump(.14, .9, -.06, .2, .85, PAL.sand); lump(.02, .93, -.17, .16, 1, PAL.cream);
      b.paint(PAL.white); b.at({ x: .15, y: .98, z: .12, rz: -.7, rx: .3 }, () => b.lathe([[.042, 0], [.058, .16], [.062, .17]], 8)); b.paint(PAL.red); b.at({ x: -.18, y: 1.0, z: -.08, rz: .9 }, () => b.cyl({ r: .05, h: .15, seg: 8, ch: .008 }));
    },
    news(b) {
      b.push({ s: 1.14 }); [[-.58, .05, PAL.red, .9], [0, -.03, PAL.navy, 1.1], [.57, .02, PAL.cab, .86]].forEach(([x, ry, hex, k], i) => b.at({ x, ry, z: i === 1 ? .03 : 0 }, () => {
        b.paint(PAL.soot); b.box({ w: .4, h: .05, d: .38 }); b.box({ w: .12, h: .4, d: .14, y: .04 });
        b.paint(hex, { k, gloss: .1 }); b.at({ ry: -H }, () => b.extrude([[-.2, .42], [.2, .42], [.215, .45], [.215, .9], [.13, 1.07], [-.2, 1.09]], .46));
        b.paint(PAL.bone); b.rect(-.185, .5, .185, .8, .219); b.paint(PAL.glassDark, { gloss: .8 }); b.rect(-.165, .52, .165, .78, .223);
        b.paint(PAL.steel, { gloss: .3 }); b.box({ w: .3, h: .025, d: .04, y: .835, z: .235, ch: .008 }); b.box({ w: .1, h: .13, d: .06, x: .13, y: 1.06, z: .02, ch: .015 });
      })); b.pop();
    },
    mailbox(b) {
      b.push({ s: 1.14 }); const hex = mix(PAL.navy, PAL.denim, .62), top = Array.from({ length: 7 }, (_, i) => { const a = i / 6 * PI; return [Math.cos(a) * .27, .98 + Math.sin(a) * .27]; });
      b.paint(hex, { k: .8 }); for (const x of [-.23, .23]) for (const z of [-.2, .2]) b.box({ w: .06, h: .2, d: .06, x, z });
      b.paint(hex, { gloss: .12 }); b.at({ ry: -H }, () => b.extrude([[-.27, .17], [.27, .17], ...top], .54));
      b.paint(hex, { k: 1.15 }); for (const x of [-.278, .278]) b.at({ x, ry: -H }, () => b.extrude([[-.29, .15], [.29, .15], ...top.map(([u, y]) => [u * 1.07, .98 + (y - .98) * 1.07])], .025));
      b.paint(hex, { k: .72 }); b.box({ w: .46, h: .2, d: .05, y: .86, z: .265, ch: .02 }); b.paint(PAL.steel, { gloss: .3 }); b.box({ w: .3, h: .025, d: .05, y: .99, z: .3, ch: .008 });
      b.paint(PAL.white); b.rect(-.12, .52, .12, .72, .276); b.paint(hex); for (const y of [.57, .62, .67]) b.rect(-.09, y - .008, .09, y + .008, .281); b.pop();
    },
    bikes(b) {
      b.paint(PAL.steel, { gloss: .25, k: .92 });
      for (let i = 0; i < 4; i++) b.at({ x: -1.95 + i * 1.3 }, () => {
        const p = [[-.34, 0, 0], [-.34, .62, 0]]; for (let j = 1; j < 6; j++) { const a = PI - j / 6 * PI; p.push([Math.cos(a) * .34, .62 + Math.sin(a) * .28, 0]); } p.push([.34, .62, 0], [.34, 0, 0]);
        b.tube(p, .038, 6); for (const x of [-.34, .34]) b.cyl({ r: .07, h: .015, x, seg: 8 });
      });
    },
    hotdog(b) {
      cart(b, PAL.red, CREAM);
      b.paint(PAL.steel, { gloss: .45 }); for (const x of [-.62, -.16]) { b.box({ w: .42, h: .07, d: .56, x, y: 1.05, z: -.08, ch: .03 }); b.paint(PAL.soot); b.box({ w: .14, h: .035, d: .04, x, y: 1.12, z: -.08, ch: .012 }); b.paint(PAL.steel, { gloss: .45 }); }
      b.box({ w: .46, h: .04, d: .6, x: .58, y: 1.05, z: -.1, ch: .012 }); b.paint(PAL.glassTeal, { gloss: .8 }); b.box({ w: .4, h: .28, d: .5, x: .58, y: 1.09, z: -.1, ch: .02 }); b.paint(PAL.steel, { gloss: .35 }); b.box({ w: .46, h: .04, d: .58, x: .58, y: 1.37, z: -.1, ch: .012 });
      [[-.34, PAL.red], [-.24, PAL.ochre]].forEach(([x, c]) => { b.paint(c); b.lathe([[.032, 1.05], [.034, 1.19], [.012, 1.22], [.006, 1.27]], 8, { x, z: .36 }); });
      umbrella(b, .2, PAL.red, CREAM);
    },
    pretzel(b) {
      cart(b, PAL.navy, PAL.cab);
      // A whole row of big pretzels swinging off a rail over the counter.
      b.paint(PAL.cab); for (const x of [-.86, .86]) b.box({ w: .06, h: .98, d: .06, x, y: 1.05, z: .3, ch: .012 }); b.box({ w: 1.84, h: .08, d: .08, y: 1.98, z: .3, ch: .015 });
      const P = [[.07, -.1, .02], [0, -.01, .02], [-.07, .07, 0], [-.14, .05, 0], [-.15, -.04, 0], [-.08, -.11, 0], [0, -.125, 0], [.08, -.11, 0], [.15, -.04, 0], [.14, .05, 0], [.07, .07, 0], [0, -.01, -.02], [-.07, -.1, .02]];
      [[-.66, .06], [-.33, -.09], [0, .04], [.33, -.05], [.66, .1]].forEach(([x, rz], i) => { b.paint(mix(PAL.rust, PAL.ochre, .4 + (i % 2) * .15)); const c = b.c; soft(b, (q) => { q.c = c; q.glow = q.gloss = 0; q.at({ x, y: 1.765, z: .3, rz, s: .82 }, () => q.tube(P, .034, 5)); q.paint(PAL.steel); q.box({ w: .016, h: .15, d: .016, x, y: 1.84, z: .3 }); }, (u, y) => [Math.max(0, 1.98 - y) * .07, 0, x * 5]); });
      b.paint(PAL.umber); b.box({ w: 1.02, h: .06, d: .52, x: -.32, y: 1.05, z: -.12, ch: .012 }); // and a tray of them, stacked flat
      for (let i = 0; i < 5; i++) { b.paint(mix(PAL.rust, PAL.ochre, .35 + (i % 3) * .12)); b.at({ x: -.62 + (i % 3) * .3, y: 1.15 + Math.floor(i / 3) * .07, z: -.12 + (i % 2) * .05, rx: -H + .1, ry: i * .7 }, () => b.tube(P, .032, 4)); }
      b.paint(PAL.steel, { gloss: .45 }); b.box({ w: .5, h: .16, d: .5, x: .55, y: 1.05, z: -.08, ch: .03 }); b.paint(PAL.soot); b.box({ w: .4, h: .02, d: .4, x: .55, y: 1.205, z: -.08, ch: .006 });
      umbrella(b, .245, PAL.navy, CREAM); // the pole stands in the gap between tray and griddle
    },
    foodcart(b) {
      const S = { gloss: .4 };
      b.paint(PAL.soot); b.box({ w: 2.5, h: .14, d: 1.18, y: .28, ch: .03 }); for (const x of [-.75, .85]) for (const z of [-.68, .68]) wheel(b, x, z, .195, .12); // small wheels, wholly under the floor
      b.paint(PAL.steel, S); b.box({ w: 2.7, h: .74, d: 1.6, y: .4, ch: .04 });
      b.paint(PAL.red, { k: .92 }); b.box({ w: 2.56, h: .4, d: .03, y: .56, z: .805, ch: .01 }); b.paint(PAL.cab); b.box({ w: 2.56, h: .07, d: .035, y: .97, z: .806, ch: .01 });
      b.paint(PAL.steel, S); for (const x of [-1.31, 1.31]) b.box({ w: .08, h: 1.22, d: 1.56, x, y: 1.13, ch: .02 }); b.box({ w: 2.6, h: 1.22, d: .07, y: 1.13, z: -.745, ch: .02 }); b.box({ w: 2.6, h: .34, d: .07, y: 2.01, z: .745, ch: .02 });
      b.paint(PAL.steel, { k: .8 }); b.box({ w: 2.86, h: .11, d: 1.74, y: 2.33, ch: .04 }); b.box({ w: .5, h: .24, d: .5, x: -.6, y: 2.43, z: -.2, ch: .05 }); b.cyl({ r: .09, h: .4, x: .5, y: 2.42, z: -.3, seg: 10, ch: .015 });
      // Inside: lit back wall, hood, griddle, stacked trays.
      b.paint(PAL.lamp, { glow: .5, k: .7 }); b.rect(-1.25, 1.2, 1.25, 1.98, -.7); b.paint(PAL.lamp, { glow: 1.3 }); b.box({ w: 1.7, h: .04, d: .08, y: 2.0, z: .3 });
      b.paint(PAL.steel, { gloss: .35, k: .75 }); b.box({ w: 1.1, h: .2, d: .6, x: -.55, y: 1.78, z: -.36, ch: .04 }); b.box({ w: 1.1, h: .09, d: .6, x: -.55, y: 1.14, z: -.2, ch: .02 });
      b.paint(PAL.bone); for (let i = 0; i < 3; i++) b.box({ w: .34, h: .055, d: .3, x: .45 + (i % 2) * .02, y: 1.14 + i * .06, z: -.3, ch: .012 }); b.paint(PAL.ochre); b.box({ w: .26, h: .26, d: .26, x: .95, y: 1.14, z: -.3, ch: .03 });
      b.paint(PAL.steel, S); b.box({ w: 2.4, h: .04, d: .3, y: 1.13, z: .92, ch: .012 });
      [[.7, PAL.red], [.8, PAL.ochre], [.9, PAL.bone]].forEach(([x, c]) => { b.paint(c); b.lathe([[.032, 1.17], [.034, 1.31], [.012, 1.34], [.006, 1.38]], 8, { x, z: .92 }); });
      for (let i = 0; i < 9; i++) { // striped awning with a dropped edge
        const x0 = -1.26 + i * .28, x1 = x0 + .28; b.paint(i % 2 ? CREAM : PAL.red, { k: i % 2 ? 1 : .92 });
        b.quad([x0, 2.2, .79], [x1, 2.2, .79], [x1, 2.02, 1.18], [x0, 2.02, 1.18], [0, 1, .4]); soft(b, (q) => { q.paint(i % 2 ? CREAM : PAL.red, { k: i % 2 ? 1 : .92 }); q.quad([x0, 1.92, 1.18], [x1, 1.92, 1.18], [x1, 2.02, 1.18], [x0, 2.02, 1.18], [0, 0, 1]); q.paint(PAL.umber); q.quad([x0, 1.92, 1.165], [x1, 1.92, 1.165], [x1, 2.02, 1.165], [x0, 2.02, 1.165], [0, 0, -1]); }, (x, y) => [0, (2.02 - y) * .28, x * 4]);
        b.paint(PAL.umber); b.quad([x0, 2.18, .79], [x1, 2.18, .79], [x1, 2.0, 1.165], [x0, 2.0, 1.165], [0, -1, -.4]);
      }
      b.paint(PAL.bone); b.lathe([[.1, .36], [.14, .4], [.14, .78], [.1, .86], [.04, .88], [.04, .94]], 10, { x: 1.5, z: -.4 }); b.paint(PAL.soot); b.box({ w: .34, h: .05, d: .34, x: 1.48, y: .31, z: -.4, ch: .01 });
    },
  };
  function cart(b, hex, band) {
    for (const z of [-.48, .48]) wheel(b, -.46, z, .34, .08);
    b.paint(PAL.soot); b.box({ w: .06, h: .42, d: .06, x: .72, y: 0, z: .3, ch: .012 }); b.box({ w: .06, h: .42, d: .06, x: .72, y: 0, z: -.3, ch: .012 });
    b.paint(PAL.steel, { gloss: .35 }); b.box({ w: 1.72, h: .62, d: .82, y: .38, ch: .035 });
    b.paint(hex, { k: .95 }); b.box({ w: 1.58, h: .4, d: .03, y: .47, z: .41, ch: .01 }); b.paint(band); b.box({ w: 1.58, h: .06, d: .034, y: .88, z: .41, ch: .01 });
    b.paint(PAL.steel, { gloss: .4, k: 1.08 }); b.box({ w: 1.86, h: .05, d: .96, y: 1, ch: .015 });
    b.tube([[-.86, .9, -.34], [-1.08, .95, -.34], [-1.08, .95, .34], [-.86, .9, .34]], .018, 5);
  }
  function umbrella(b, x, hexA, hexB) {
    b.paint(PAL.steel, { gloss: .2 }); b.cyl({ r: .032, h: 1.75, x, y: 1.02, seg: 6 });
    const R = [[.03, .62], [.42, .55], [.95, .32], [1.36, 0], [1.36, -.17], [1.32, -.17], [.9, .24], [.03, .5]].map(([r, y]) => ring({ x, y: y + 2.3, rx: r, n: 8 }));
    soft(b, (q) => { q.paint(hexB); q.loft(R, { flat: true, colorAt: (i, j) => (i >= 4 ? PAL.umber : j % 2 ? hexA : hexB) }); }, (u, y, z) => { const r = Math.hypot(u - x, z) / 1.36; return [.03 * r * r, .016 * r * r * r, 2 * Math.atan2(z, u - x)]; });
    b.paint(hexA); b.lathe([[.05, 2.9], [.06, 2.97], [.01, 3.06]], 6, { x });
  }

  const BODY = { lamp: [.34], hydrant: [.28], bin: [.42], news: [2, .56], mailbox: [.7, .66], bikes: [4.6, .16], hotdog: [2, 1], pretzel: [2, 1], foodcart: [2.9, 1.65] };
  const atKerb = (type, west, z) => {
    const x = KERB_STRIPS[west ? 0 : 1][0] + (west ? -.1 : .12), ry = west ? -H : H, s = BODY[type], long = type === 'bikes' && RACKS.length % 2 === 1, w = s.length === 1 ? s[0] * 2 : s[0] + (long ? 1 : 0), d = s.length === 1 ? s[0] * 2 : Math.max(s[1], type === 'bikes' ? .75 : 0);
    // A step along the kerb if something else stands there already, a crossing begins or a side street cuts in; nothing at all if that does not help.
    const shift = [0, .5, -.5, 1, -1, 1.7, -1.7].find((o) => roomy(x, z + o, w, d, ry) && !isRoad(x, z + o - w / 2) && !isRoad(x, z + o + w / 2) && !STREETS.some((q) => crossZ(q).some((c) => Math.abs(z + o - c) < 1.3 + w / 2)));
    if (shift === undefined) return; z += shift;
    stand(x, z, ry, M[type]); if (s.length === 1) ctx.collide.circle(x, z, s[0]); else ctx.collide.box(x, z, s[0], s[1], ry);
    taken.push({ x, z, r: long ? 2.8 : Math.max(1, s[0] / 2) }); if (type === 'bikes') RACKS.push([x, z, ry]); if (type === 'hydrant') HYDRANTS.push([x, z, ry]);
    const c = Math.cos(ry), k = Math.sin(ry), out = (u, y, v) => [x + u * c + v * k, CURB + y, z - u * k + v * c], perch = (...L) => PERCHES.push(L.map(([u, y, v, a = 0]) => [...out(u, y, v), ry + a]));
    if (type === 'hotdog') VENTS.push([...out(-.39, 1.13, -.08), .95, .07, .20]); if (type === 'pretzel') VENTS.push([...out(.55, 1.23, -.08), .55, .06, .15]); if (type === 'foodcart') VENTS.push([...out(.5, 2.82, -.3), 2.6, .09, .55]);
    if (type === 'lamp') perch([0, 9.275, -1.5, PI], [0, 9.20, -.75, PI]); if (type === 'foodcart') perch([.15, 2.44, .45], [1.1, 2.44, .1, .8], [.95, 2.44, -.55, -2.2]);
  };
  // Rhythm: lamps keep the beat, a bin sits by most of them, everything else gathers in small groups with quiet kerb between.
  const WEST = {
    lamp: [-217.5, -191, -173, -147, -122, -96, -67, -41, -15, 13, 39, 66, 94, 120, 146, 173, 199, 222.5], bin: [-215.7, -176, -145, -93.6, -61, -13.2, 15, 63, 122, 143.6, 175, 218.8],
    hydrant: [-207, -113, -27, 29, 104, 182], news: [-211.3, -118.6, -21.6, 97.4, 204.2], mailbox: [-188.6, -64.6, 52.4, 201.6], bikes: [-200, -107, 22.4, 189.6],
    hotdog: [-138, 46], pretzel: [-101, 130], foodcart: [-33],
  };
  const EAST = {
    lamp: [-225, -198, -173.5, -140, -112, -91.5, -60, -34, 20, 46, 99, 127, 177, 203], bin: [-223.1, -142, -58.1, -13, 22, 67, 101, 147, 186, 222.4],
    hydrant: [-214, -119, -19, 36, 112, 219.6], news: [-194.4, -103, 30.6, 180.4], mailbox: [-176.3, -54, 139], bikes: [-184, -46, 133], hotdog: [-205, 56], pretzel: [-26], foodcart: [-130, 193],
  };
  for (const [set, west] of [[WEST, true], [EAST, false]]) for (const [type, zs] of Object.entries(set)) for (const z of zs) atKerb(type, west, z);

  // ---------------------------------------------------------------- subway stairs
  for (const s of SUBWAYS) {
    const L = s.z1 - s.z0, w = STAIR_HALF, z = s.dir > 0 ? s.z0 : s.z1, b = area(s.x, z), n = 15, rise = .172, run = .32, low = -2.75;
    b.push({ x: s.x, y: CURB, z, ry: s.dir > 0 ? 0 : PI }); // +z runs down the stairs
    for (let i = 0; i < n; i++) {
      const y = -rise * (i + 1), k = Math.max(.14, 1 - i * .075); b.paint(PAL.concrete, { k });
      b.quad([-w, y, i * run], [w, y, i * run], [w, y, (i + 1) * run], [-w, y, (i + 1) * run], [0, 1, 0]); b.quad([-w, y, i * run], [w, y, i * run], [w, y + rise, i * run], [-w, y + rise, i * run], [0, 0, 1]);
      b.paint(PAL.cab, { k: k * .62 }); b.quad([-w, y + .004, i * run + .005], [w, y + .004, i * run + .005], [w, y + .004, i * run + .05], [-w, y + .004, i * run + .05], [0, 1, 0]);
    }
    b.paint(PAL.ink, { k: .5 }); b.quad([-w, low + .15, n * run], [w, low + .15, n * run], [w, low + .15, L], [-w, low + .15, L], [0, 1, 0]);
    // Tiled well, falling into the dark.
    [[0, -.55, .82], [-.55, -.72, 0], [-.72, -1.3, .42], [-1.3, -2, .2], [-2, low, .08]].forEach(([y1, y0, k]) => {
      if (k) b.paint(PAL.bone, { k, gloss: .12 }); else b.paint(PAL.bottle, { k: .8 });
      for (const x of [-w, w]) b.quad([x, y0, 0], [x, y0, L], [x, y1, L], [x, y1, 0], [-x, 0, 0]);
      b.quad([-w, y0, L], [w, y0, L], [w, y1, L], [-w, y1, L], [0, 0, -1]);
    });
    for (const x of [-w + .07, w - .07]) { b.paint(PAL.steel, { gloss: .3 }); b.tube([[x, .86, .1], [x, .86 - rise / run * (n * run), n * run + .1]], .022, 6); }
    // Granite curb, green railing.
    b.paint(PAL.granite, { k: 1.05 }); for (const x of [-w - .09, w + .09]) b.box({ w: .18, h: .3, d: L + .18, x, z: L / 2 + .09, ch: .025 }); b.box({ w: 2 * w, h: .3, d: .18, z: L + .09, ch: .025 });
    const rail = (len) => {
      b.box({ w: len, h: .05, d: .055, x: len / 2, y: 1.04, ch: .012 }); b.box({ w: len, h: .035, d: .035, x: len / 2, y: .39 }); b.box({ w: len, h: .03, d: .03, x: len / 2, y: .9 });
      const m = Math.max(1, Math.round(len / 1.45)); for (let i = 0; i <= m; i++) { b.box({ w: .06, h: .82, d: .06, x: .03 + (len - .06) * i / m, y: .28, ch: .012 }); }
      const q = Math.round(len / .19); for (let i = 1; i < q; i++) b.tube([[len * i / q, .4, 0], [len * i / q, .91, 0]], .009, 3, { capStart: false, capEnd: false });
    };
    b.paint(GREEN, { k: .95 });
    // Side rails run from just behind the foot of the entrance posts to just before the rail across the back; a short link ties them to the posts.
    for (const x of [-w - .09, w + .09]) { b.at({ x, z: .15, ry: -H }, () => rail(L - .095)); b.box({ w: .05, h: .04, d: .07, x, y: 1.045, z: .125 }); }
    b.at({ x: -w - .09, z: L + .09 }, () => rail(2 * w + .18));
    // Entrance posts, globes and name board.
    for (const x of [-w - .09, w + .09]) {
      b.paint(GREEN, { k: .9 }); b.lathe([[.085, .28], [.085, .42], [.05, .5], [.042, 2.5], [.075, 2.54], [.1, 2.6], [.085, 2.63]], 10, { x, z: .05 });
      b.paint(mix(PAL.copper, PAL.bottle, .3), { glow: 1.1, gloss: .15 }); b.ball({ r: .175, x, y: 2.78, z: .05, seg: 14, rows: 8 }); b.paint(GREEN); b.lathe([[.06, 2.94], [.04, 2.98], [.012, 3.04]], 8, { x, z: .05 });
    }
    b.paint(PAL.ink); b.box({ w: 2 * w + .1, h: .36, d: .06, y: 2.1, z: .05, ch: .012 });
    const art = ctx.decals.art('subway:' + s.station, 640, 140, (g, W, Hh) => {
      g.fillStyle = css(PAL.ink); g.fillRect(0, 0, W, Hh); g.fillStyle = css(PAL.white); g.fillRect(12, 14, W - 24, 5); g.textAlign = 'left'; g.textBaseline = 'middle';
      g.font = `800 58px ${FONT}`; g.fillText(s.station, 22, 58, W - 44); g.font = `600 36px ${FONT}`; g.fillText('Subway', 22, 110, W - 44);
    });
    stick(b, { y: 2.28, z: .015, ry: PI }, 1.5, .33, art); stick(b, { y: 2.28, z: .085 }, 1.5, .33, art);
    b.pop();
  }

  // ---------------------------------------------------------------- plaza: tables, planters, bollards
  const RED = mix(PAL.red, PAL.oxblood, .22);
  const table = (b) => {
    b.paint(RED); b.lathe([[.31, .715], [.335, .725], [.335, .74], [.32, .748]], 16); b.lathe([[.03, .2], [.022, .3], [.022, .66], [.07, .715]], 8);
    for (let i = 0; i < 3; i++) { const a = i / 3 * PI * 2; b.tube([[Math.sin(a) * .29, .012, Math.cos(a) * .29], [Math.sin(a) * .16, .07, Math.cos(a) * .16], [0, .24, 0]], .014, 5); }
  };
  const chair = (b) => { // folding bistro chair, seat front toward +z
    b.paint(RED, { k: .94 });
    for (const x of [-.18, .18]) { b.tube([[x, .01, .2], [x, .45, -.14], [x, .86, -.24]], .011, 4); b.tube([[x * .9, .01, -.24], [x * .9, .44, .17]], .011, 4); }
    b.paint(RED, { k: 1.08 }); for (let i = 0; i < 4; i++) b.box({ w: .37, h: .014, d: .075, y: .448, z: -.115 + i * .092 });
    b.box({ w: .39, h: .075, d: .014, y: .77, z: -.226 }); b.box({ w: .39, h: .055, d: .014, y: .655, z: -.196 }); b.box({ w: .32, h: .014, d: .014, y: .2, z: .06 });
  };
  const seats = { // [x, z, chair angles]
    south: [[14.5, 91, [.5, 3.4]], [14.4, 95, [1.9, 4.5, 6]], [16.6, 98.4, [.2, 2.7]], [14.3, 100.6, [3.6, 5.5]], [17.6, 103.2, [1.2, 3.1, 5]], [15, 104.6, [2.2]]],
    station: [[16, 127, [.8, 3.9]], [19.2, 128.4, [2.1, 5.2, .4]], [16.4, 131.5, [1.5, 4.4]], [22.6, 130, [3, 5.9]], [20, 134, [.9, 2.8, 4.9]], [24.8, 135.5, [2, 5.1]], [16.2, 138, [.3, 3.2]], [22.4, 139.5, [1.1, 4.2]], [19, 142.4, [2.5, 5.6, .7]], [26.6, 141.8, [3.7]], [23.5, 145.2, [.2, 3.5]]],
    duffy: [[-17, -101.5, [1, 4]], [-20.4, -102.6, [2.4, 5.3, .5]], [-17.2, -105.6, [3.3, 6.1]], [-21.6, -106.3, [1.7, 4.6]], [-17, -119.6, [.6, 2.9]], [-21.5, -119.4, [2, 4.8]]],
  };
  for (const { name } of PLAZAS) for (const [x, z, chairs] of seats[name] || []) {
    if (!free(x, z, 1)) continue; taken.push({ x, z, r: 1.05 });
    stand(x, z, chairs[0] * .7, table); ctx.collide.circle(x, z, .34);
    chairs.forEach((a, i) => { const d = .66 + (i % 3) * .09, cx = x + Math.sin(a) * d, cz = z + Math.cos(a) * d; stand(cx, cz, a + PI + (i % 2 ? .22 : -.13), chair); ctx.collide.circle(cx, cz, .23); });
  }

  let seed = 11;
  const plants = []; // where planters stand; planters.js grows them
  const planter = (x, z) => { seed++; plants.push([x, z]); };
  const bollard = (b) => {
    b.paint(PAL.steel, { k: .7 }); b.cyl({ r: .15, h: .03, seg: 8 }); b.paint(PAL.steel, { gloss: .3 }); b.lathe([[.1, .03], [.1, .8], [.095, .83], [.1, .845], [.1, .9], [.075, .94], [.01, .95]], 8);
  };
  // Where Broadway meets each street: steel posts on the kerb, planters set back behind the footway.
  const MOUTHS = { 47: [1], 46: [-1, 1], 44: [-1, 1], 43: [-1, 1], 42: [-1] };
  const signPole = (s, sd) => {
    const z = s.z + sd * (s.road + .42);
    for (const o of [4.6, -4.6, 6.4, -6.4, 1.2, -1.2, 8]) {
      const x = SLOPE * z + o; if (Math.abs(x) < 14 || !free(x, z, .08)) continue;
      taken.push({ x, z, r: .5 }); ctx.collide.circle(x, z, .1);
      stand(x, z, 0, (b) => {
        b.paint(POLE); b.lathe([[.14, 0], [.14, .08], [.065, .13], [.055, 3.6], [.085, 3.63], [.02, 3.76]], 8);
        blade(b, { x: .76, y: 2.88 }, 1.42, .36, plate('W' + s.n, `W ${s.n} St`, SIGN));
        const t = -H + Math.atan(SLOPE), c = Math.cos(t), k = Math.sin(t); blade(b, { x: c * .78, y: 3.33, z: -k * .78, ry: t }, 1.42, .36, plate('Bway', 'Broadway', SIGN));
      });
      return;
    }
  };
  for (const s of STREETS) if (s.n !== 45) signPole(s, s.n === 42 ? -1 : 1);
  for (const s of STREETS) for (const sd of MOUTHS[s.n] || []) {
    const zb = s.z + sd * (s.road + .42), zp = s.z + sd * (s.half + .75);
    for (let i = -5; i <= 5; i++) { const x = SLOPE * zb + i * 1.55; if (Math.abs(x) < 14 || !free(x, zb, .1)) continue; stand(x, zb, 0, bollard); ctx.collide.circle(x, zb, .15); taken.push({ x, z: zb, r: .3 }); }
    for (const o of [-7.4, -5.7, -1.3, .4, 5.2, 6.9]) { const x = SLOPE * zp + o; if (Math.abs(x) < 14.5 || !free(x, zp, .6)) continue; planter(x, zp); ctx.collide.circle(x, zp, .56); taken.push({ x, z: zp, r: .7 }); }
  }
  for (const [x, z] of [[13.9, 88.9], [18.4, 100.4], [14.6, 147.4], [30.2, 147], [25.4, 127.2], [-23.4, -92.6], [-24.4, -116.4]]) if (free(x, z, .6)) { planter(x, z); ctx.collide.circle(x, z, .56); taken.push({ x, z, r: .7 }); }

  // ---------------------------------------------------------------- side streets: bare trees in iron grates
  const BARK = mix(PAL.umber, PAL.granite, .38);
  const tree = (b) => {
    const r = rng(seed++), lx = (r() - .5) * .07, lz = (r() - .5) * .05, ph = r() * 6, c = (y) => [lx * y + .05 * (Math.sin(y * 1.2 + ph) - Math.sin(ph)), y, lz * y + .04 * (Math.cos(y + ph) - Math.cos(ph))];
    // Grate lies on the footway side of the trunk.
    b.paint(PAL.umber, { k: .55 }); b.quad([-.6, .014, -.1], [.6, .014, -.1], [.6, .014, 1], [-.6, .014, 1], [0, 1, 0]);
    b.paint(PAL.granite, { k: .62 }); for (let i = 0; i < 9; i++) { const x = -.56 + i * .14; b.quad([x - .035, .024, i > 2 && i < 6 ? .2 : -.06], [x + .035, .024, i > 2 && i < 6 ? .2 : -.06], [x + .035, .024, .96], [x - .035, .024, .96], [0, 1, 0]); }
    // The crown keeps to a narrow slot between the wall signs and awnings on one side and the roofs of trucks on the other.
    const slot = (p) => [p[0], p[1], p[2] > 0 ? .8 * Math.tanh(p[2] / .8) : -.95 * Math.tanh(-p[2] / .95)];
    soft(b, (b) => {
    b.paint(BARK); b.tube([0, .25, 1.1, 2.2, 3.3, 4.4, 5.5].map(c), (t) => (t < .01 ? .135 : .1 - .088 * t), 6);
    const twig = (p, a, up, l) => b.tube([p, slot([p[0] + Math.cos(a) * l * .5, p[1] + l * up * .45, p[2] + Math.sin(a) * l * .5]), slot([p[0] + Math.cos(a) * l * .8, p[1] + l * up, p[2] + Math.sin(a) * l * .8])], (t) => .015 - .01 * t, 3, { capStart: false });
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4 + ph + r() * .5, y = 2.3 + i * .38, l = 1.9 - i * .19 + r() * .3, p = c(y), q = (u, v) => slot([p[0] + Math.cos(a) * l * u, p[1] + l * v, p[2] + Math.sin(a) * l * u * (Math.sin(a) > 0 ? .5 : .8)]), A = q(.36, .34), B = q(.66, .84), T = q(.8, 1.4);
      b.paint(BARK, { k: .94 + (i % 3) * .06 }); b.tube([p, A, B, T], (t) => .046 - .036 * t, 4, { capStart: false });
      twig(A, a + .9, .9, .85 + r() * .3); twig(B, a - .8, 1, .8 + r() * .3); twig(B, a + .5, 1.2, .75);
    }
    }, (x, y) => { const k = Math.max(0, y - 1) / 5; return [.13 * k ** 1.6, .012 * k, 0]; });
  };
  for (const s of STREETS) for (const d of [-1, 1]) [26, 34, 58, 66].forEach((u, i) => {
    const sd = ((i >> 1) + (s.n & 1) + (d > 0 ? 1 : 0)) % 2 ? 1 : -1, z = s.z + sd * (s.road + .44); let x = d * (u + (s.n * 5) % 7);
    if (s.n === 45 && d < 0 && sd > 0) x += i ? -6 : 5.5; // one either side of the marquee that hangs over the pavement from x -37.8 to -24.2
    if (Math.abs(x - (d < 0 ? BOUNDS.xMin : BOUNDS.xMax)) < 5 || !free(x, z, .1) || taken.some((o) => Math.hypot(o.x - x, o.z - z) < 1.6)) return;
    stand(x, z, sd > 0 ? 0 : PI, tree); ctx.collide.circle(x, z, .16); taken.push({ x, z, r: 1 });
  });

  // ---------------------------------------------------------------- striped steam stacks over side-street manholes, tight to the kerb
  const stack = (b) => {
    // Five fat bands of orange and white, a flared foot, a thick lip.
    const O = mix(PAL.red, PAL.cab, .42), T = STACK_TOP, n = 5, y = (i) => .2 + (T - .28) * i / n;
    b.paint(PAL.soot); b.box({ w: 1, h: .06, d: 1, ch: .015 }); b.paint(O, { k: .8 }); b.lathe([[.47, .06], [.47, .13], [.39, .22]], 16);
    for (let i = 0; i < n; i++) { b.paint(i % 2 ? PAL.white : O); b.loft([ring({ y: y(i), rx: .37, n: 16 }), ring({ y: y(i + 1), rx: .37, n: 16 })], { capStart: false, capEnd: false }); }
    b.paint(O, { k: .85 }); hoop(b, .35, T - .13, T, .06, 16); b.paint(PAL.ink); b.cyl({ r: .355, h: .03, y: T - .16, seg: 12 });
  };
  for (const [x, z] of STACKS) { stand(x, z, 0, stack); ctx.collide.circle(x, z, .5); }

  // ---------------------------------------------------------------- sidewalk shed on 47th Street
  {
    const { x0, x1, zKerb, zWall } = SHED, b = area((x0 + x1) / 2, zKerb), n = 10, w = (x1 - x0) / n, mid = (zKerb + zWall) / 2, PLY = mix(PAL.bottle, PAL.slate, .25);
    b.push({ y: CURB });
    for (let i = 0; i <= n; i++) {
      const x = x0 + i * w;
      for (const z of [zKerb, zWall]) { b.paint(PAL.steel, { k: .82 }); b.cyl({ r: .032, h: 2.75, x, y: .02, z, seg: 6 }); b.box({ w: .2, h: .02, d: .16, x, z }); ctx.collide.circle(x, z, .06); }
      b.paint(PAL.rust, { k: .7 }); b.box({ w: .09, h: .14, d: zKerb - zWall + .5, x, y: 2.9, z: mid, ch: .012 });
    }
    b.paint(PAL.rust, { k: .85 }); for (const z of [zKerb, zWall]) b.box({ w: x1 - x0 + .5, h: .16, d: .1, x: (x0 + x1) / 2, y: 2.75, z, ch: .012 });
    b.paint(PAL.sand, { k: .75 }); b.box({ w: x1 - x0 + .6, h: .07, d: zKerb - zWall + .36, x: (x0 + x1) / 2, y: 3.04, z: mid - .02, ch: .012 });
    for (let i = 0; i < n; i++) { // plywood parapet, one odd sheet, joints left open
      b.paint(i === 6 ? mix(PLY, PAL.concrete, .3) : PLY, { k: i % 3 === 1 ? .92 : 1 }); b.box({ w: w - .03, h: 1.06, d: .04, x: x0 + (i + .5) * w, y: 3.1, z: zKerb + .13, ch: .008 });
      if (i % 3 !== 1) { b.paint(PAL.steel, { k: .8 }); b.tube([[x0 + i * w, 2.1, zKerb], [x0 + (i + .24) * w, 2.76, zKerb]], .02, 5); b.tube([[x0 + (i + 1) * w, 2.1, zKerb], [x0 + (i + .76) * w, 2.76, zKerb]], .02, 5); b.tube([[x0 + i * w, .35, zWall], [x0 + (i + 1) * w, 2.5, zWall]], .018, 5); }
      if (i % 3 === 1) { b.paint(PAL.soot); b.cyl({ r: .07, h: .07, x: x0 + (i + .5) * w, y: 2.97, z: mid, seg: 8 }); b.paint(PAL.lamp, { glow: 1.5 }); b.lathe([[.06, 2.97], [.065, 2.9], [.03, 2.84]], 8, { x: x0 + (i + .5) * w, z: mid }); }
    }
    // End boards step down near the wall: the shop awnings hang there, valance from y 3.65, out to z -167.8.
    const zStep = zWall + .95; for (const x of [x0 - .2, x1 + .2]) { b.paint(PLY, { k: .94 }); b.box({ w: .04, h: 1.06, d: zKerb + .05 - zStep, x, y: 3.1, z: (zKerb + .05 + zStep) / 2, ch: .008 }); b.box({ w: .04, h: .34, d: zStep - zWall + .04, x, y: 3.1, z: (zStep + zWall - .06) / 2, ch: .008 }); }
    b.paint(PAL.steel, { k: .8 }); b.box({ w: x1 - x0 + .4, h: .05, d: .07, x: (x0 + x1) / 2, y: 4.17, z: zKerb + .13, ch: .01 });
    b.pop();
  }

  // ---------------------------------------------------------------- blue police sawhorses closing the ends
  const BLUE = mix(PAL.denim, PAL.navy, .22);
  const police = ctx.decals.art('police', 900, 60, (g, w, h) => { g.fillStyle = css(PAL.white); g.font = `800 50px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('POLICE LINE   DO NOT CROSS', w / 2, h * .54, w - 20); });
  const horse = (b) => {
    b.paint(BLUE, { k: 1.12 }); b.box({ w: 2.55, h: .2, d: .045, y: .83, ch: .01 });
    b.paint(BLUE, { k: .85 }); for (const x of [-.98, .98]) { for (const s of [-1, 1]) b.at({ x, y: .012, z: s * .3, rx: -s * .3 }, () => b.box({ w: .09, h: .94, d: .04 })); b.box({ w: .03, h: .08, d: .42, x: x * .94, y: .3 }); }
    stick(b, { y: .93, z: .028 }, 2.3, .15, police); stick(b, { y: .93, z: -.028, ry: PI }, 2.3, .15, police);
  };
  let hn = 0;
  const putHorse = (x, z, ry) => { const t = ry + [.05, -.07, .02, -.03, .09][hn++ % 5]; for (const o of [0, .35, -.35, .7, -.7]) { const X = x + Math.cos(ry) * o, Z = z - Math.sin(ry) * o; if (!roomy(X, Z, 2.55, .72, t, 0)) continue; stand(X, Z, t, horse); ctx.collide.box(X, Z, 2.55, .5, t); return; } };
  const line = (a, b, put) => { const n = Math.max(1, Math.floor((b - a) / 2.75)), w = (b - a) / n; for (let i = 0; i < n; i++) put(a + (i + .5) * w); };
  for (const s of STREETS) for (const x of [BOUNDS.xMin + .7, BOUNDS.xMax - .7]) line(s.z - s.road + .4, s.z + s.road - .4, (z) => putHorse(x, z, x < 0 ? H : -H));
  // South end: just past the 42nd Street footway, which people still use.
  for (const [a, b] of [[-14.7, -8], [7.2, 14.7], [51.5, 74.5]]) /* clear of the signal poles at x -7.6 and 6.6 */ line(a, b, (x) => putHorse(x, BOUNDS.zMax + 2.1, PI));
  for (const [a, b] of [[-14.7, -6.9], [5.9, 14.7], [-71, -46.5]]) line(a, b, (x) => putHorse(x, BOUNDS.zMin + .8, 0));

  // ---------------------------------------------------------------- hand over, and run the lights
  plantBeds(ctx, plants);
  for (const [k, b] of groups) ctx.add('props-' + k, b, { cast: true }); softs.done();
  const lamps = Object.fromEntries(Object.entries(LIT).map(([k, b]) => [k, ctx.add('signal-' + k, b)]));
  const show = (k, on) => { if (lamps[k]) lamps[k].visible = on; };
  ctx.tick((t) => {
    const c = ((t % CYCLE) + CYCLE) % CYCLE, blink = Math.floor(t * 2) % 2 === 0;
    const aG = c >= AVE_GO[0] && c < AVE_GO[1], aY = c >= AVE_GO[1] && c < AVE_GO[1] + 3, cG = c >= WALK[0] && c < WALK[1], cY = c >= WALK[1] && c < WALK[1] + 3;
    show('aG', aG); show('aY', aY); show('aR', !aG && !aY); show('cG', cG); show('cY', cY); show('cR', !cG && !cY);
    // Crossing the avenue goes with the side-street green; crossing the side street goes with the avenue.
    const walkA = cG && c < WALK[1] - 6, walkC = aG && c < AVE_GO[1] - 6;
    show('aWalk', walkA); show('aHand', !walkA && (!cG || blink)); show('cWalk', walkC); show('cHand', !walkC && (!aG || blink));
  });
}
