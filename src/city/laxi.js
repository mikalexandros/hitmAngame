// LAXI. The other taxi company. One car in every dozen cabs, and you always know when it is there.
// The livery: the old cab body in hot orange-red, cream roof, and one thick cream stripe that starts out straight at the front wing and does not stay that way.
// Every one of them has a left back door in the wrong colour, a scrape or two, and mirrors that fold, because they have to.
// How its people drive is LAXI_HABITS at the bottom; flow.js picks one for a block whenever a Laxi is in the platoon. They come very close. They never touch anybody.
import { PAL } from '../style.js';
import { mix } from '../kit.js';
import { cabIn, sheet } from './coach.js';
import { event, laneX, letOut, quietBeside } from './flow.js';

export const LAXI_RED = mix(PAL.red, PAL.ochre, .35), CREAM = PAL.cream;
const lerp = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ───────────────────────── the word ─────────────────────────
// Heavy, tight, slanted. Outlines in units of the capital height, before the slant; every letter as convex pieces. The x is two tyre tracks that cross.
const SLANT = .22, L_ = [[[0, 0], [.24, 0], [.24, 1], [0, 1]], [[.24, 0], [.60, 0], [.60, .22], [.24, .22]]];
const A_ = [ // a bowl drawn as a ring of eight pieces, and a stem
  ...Array.from({ length: 10 }, (_, i) => { const a = i / 10 * Math.PI * 2, e = (i + 1) / 10 * Math.PI * 2, p = (t, x, y) => [.31 + Math.cos(t) * x, .36 + Math.sin(t) * y]; return [p(a, .13, .155), p(a, .31, .375), p(e, .31, .375), p(e, .13, .155)]; }), [[.42, 0], [.645, 0], [.645, .72], [.42, .72]]];
const I_ = [[[0, 0], [.235, 0], [.235, .72], [0, .72]], [[0, .80], [.235, .80], [.235, 1], [0, 1]]];
/** One tyre track from a to b, w wide: two solid shoulders with slanting blocks between them. */
function track(a, b, w) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, at = (s, q) => [a[0] + ux * s - uy * q, a[1] + uy * s + ux * q], out = [], n = 5, h = w / 2;
  for (const s of [-1, 1]) out.push([at(0, s * h), at(l, s * h), at(l, s * h * .52), at(0, s * h * .52)]); for (let i = 0; i < n; i++) { const s = (i + .12) * l / n, d = l / n * .60; out.push([at(s, -h * .54), at(s + d, -h * .54), at(s + d + w * .18, h * .54), at(s + w * .18, h * .54)]); } return out;
}
const X_ = [...track([.02, .02], [.60, .72], .235), ...track([.60, .02], [.02, .72], .235)];
const WORD = [], put = (P, x) => { for (const p of P) WORD.push(p.map(([u, v]) => [x + u + v * SLANT, v])); };
put(L_, 0); put(A_, .60); put(X_, 1.285); put(I_, 1.965); export const WORD_W = 2.42; // capital height = 1

/** The word, height h, its lower left corner at the origin of at(u, v) -> [x, y, z]; out: which way it faces. */
function word(b, h, at, out) { for (const p of WORD) { const q = p.map(([u, v]) => at(u * h, v * h)); b.face(q, out); } }

// ───────────────────────── the car ─────────────────────────
/** Height of the stripe's middle along the flank, z from nose to tail. */
const swerve = (z) => (z > 1.30 ? .845 : z > .80 ? lerp(.845, .445, ss(1.30, .80, z)) : z > -.15 ? .445 : z > -.85 ? lerp(.445, .85, ss(-.15, -.85, z)) : .85 - .035 * Math.sin((z + .85) * 3.2));
const LIVERY = {
  post: PAL.ink, roofHex: CREAM,
  flanks(b, o, lo) {
    const k = lo ? .035 : .010, odd = mix(PAL.slate, PAL.steel, .35), strip = (z0, z1, w) => { for (const s of [-1, 1]) { if (s > 0 && z0 < 0 && z1 > -.94) continue; const n = Math.max(2, Math.ceil(Math.abs(z0 - z1) / .07)), G = []; for (let i = 0; i <= n; i++) { const z = lerp(z0, z1, i / n), y = swerve(z); G.push([-1, 0, 1].map((e) => [s * (o.sideX(y + e * w, z) + k), y + e * w, z])); } sheet(b, G, [0, .7, (z0 + z1) / 2]); } };
    // The door from another car: only on the driver's side, only at the back
    b.paint(odd, { gloss: .12 }); { const ys = [.385, .56, .74, .93], zs = [-.905, -.52, -.15]; sheet(b, ys.map((y) => zs.map((z) => [o.sideX(y, z) + (lo ? .02 : .004), y, z])), [0, .66, -.5]); }
    b.paint(CREAM, { gloss: .15 }); strip(2.28, 1.02, .062); strip(1.02, -.125, .062); strip(-.125, -.93, .062); strip(-.93, -2.36, .062); // cut at the door gaps, so that the doors can open
    // The word on both front doors, read forwards on the left, forwards on the right
    if (!lo) for (const s of [1, -1]) { const h = .285, zc = .44; word(b, h, (u, v) => { const y = .565 + v, Z = zc - s * (u - WORD_W * h / 2); return [s * (o.sideX(y, Z) + .009), y, Z]; }, [s, 0, 0]); }
    else for (const s of [1, -1]) b.quad([s * (o.sideX(.57, .1) + .05), .57, .12], [s * (o.sideX(.57, .76) + .05), .57, .76], [s * (o.sideX(.83, .72) + .05), .83, .72], [s * (o.sideX(.83, .08) + .05), .83, .08], [s, 0, 0]);
    if (lo) return;
    // Wear: long low scrapes, one patch of filler, a scuffed corner
    const scrape = (s, y, z0, z1, w, hex) => { b.paint(hex, { k: .9 }); const m = (z0 + z1) / 2, p = (z, e) => [s * (o.sideX(y + e, z) + .0065), y + e, z]; b.face([p(z0, 0), p(lerp(z0, z1, .2), w), p(lerp(z0, z1, .8), w * .7), p(z1, 0), p(m, -w)], [s, 0, 0]); };
    const bare = mix(PAL.steel, LAXI_RED, .35), dark = mix(LAXI_RED, PAL.soot, .5); scrape(-1, .60, -.30, -.80, .012, bare); scrape(-1, .64, -.42, -.86, .008, dark); scrape(1, .505, -1.98, -2.34, .014, bare); scrape(-1, .55, 2.36, 2.10, .016, bare); scrape(-1, .60, 2.30, 2.13, .009, dark); scrape(1, .74, 1.12, 1.24, .010, dark);
    b.paint(mix(PAL.bone, PAL.umber, .35)); { const zc = -2.05, yc = .66, P = Array.from({ length: 9 }, (_, i) => { const a = i / 9 * Math.PI * 2, r = .075 + .018 * Math.sin(i * 2.3), z = zc + Math.cos(a) * r * 1.4, y = yc + Math.sin(a) * r; return [-(o.sideX(y, z) + .0065), y, z]; }); b.face(P, [-1, 0, 0]); }
  },
  roof(b, y, zr, lo) { // a low wedge, a little askew on its bracket
    b.at({ y, z: zr, ry: .045, rz: .012 }, () => {
      b.paint(PAL.soot).box({ w: .66, h: .055, d: .20, ch: .015 }); b.paint(CREAM, { glow: .85 }); const W = .41, H = .25, f = .10, sh = .055;
      const c = (x, h, z) => [x, .045 + h * H, z * (h ? .80 : 1)]; for (const s of [-1, 1]) b.quad(c(-W, 0, s * f), c(W, 0, s * f), c(W - sh, 1, s * f), c(-W + sh, 1, s * f), [0, .1, s]);
      b.quad(c(-W + sh, 1, f), c(W - sh, 1, f), c(W - sh, 1, -f), c(-W + sh, 1, -f), [0, 1, 0]); for (const s of [-1, 1]) b.quad(c(s * W, 0, f), c(s * W, 0, -f), c(s * (W - sh), 1, -f), c(s * (W - sh), 1, f), [s, .2, 0]);
      if (lo) return; b.paint(LAXI_RED, { glow: .25 }); const h = .155; for (const s of [-1, 1]) { const at = (u, v) => { const q = .085 + v; return [s * (u - WORD_W * h / 2), q, s * (f * (1 - .20 * (q - .045) / H) + .0035)]; }; word(b, h, at, [0, .1, s]); }
    });
  },
};
/** The car, in the same form as VEHICLES of coach.js, with mirrors that fold. */
export const LAXI = { kind: 'laxi', ...cabIn(LAXI_RED, LIVERY, true) };

// ───────────────────────── the way they drive ─────────────────────────
const me = (S) => S.q[S.P.laxi.i], clear = (S) => { const q = me(S); return !!q && !q.own; };
/** Whatever else happens, they stand on the zebra a bit, and are gone before the light has made up its mind. */
function atTheLight(S, far) { const q = me(S), most = (S.b === 8 ? 1.4 : 2.7); q.over = most * far; event(S, (s, c) => { if (c > 46.7) q.over = far > .5 ? 6 : 3; return false; }); }
/** Mood for the next arm that goes up. */
const call = (m) => (S) => { if (!clear(S)) return false; atTheLight(S, .4 + S.r() * .6); S.mood = m(S); return true; };
const lean = (S, q, c, T) => { S.flash(q, c, Math.round(T / .62)); q.quiet = 0; S.say(q, 'seatLeanOut', c); q.lean = c + T; };

export const LAXI_HABITS = [
  { name: 'door first', w: 3, go: call(() => ({ early: true, rude: 1 })) }, // the door is open before the wheels are still
  { name: 'door later', w: 3, go: call((S) => ({ open: 1.6 + S.r() * 1.2, rude: 1 })) }, // and shuts by itself, a good way down the road
  { name: 'back in a hurry', w: 3, go: call((S) => ({ past: 9 + S.r() * 6, fast: 4.4, rude: 1 })) }, // seen too late: all of it again, backwards
  { name: 'across two lanes', w: 3, go: call(() => ({ askew: true, rude: 1 })) },
  { name: 'not worth it', w: 1.4, go: call(() => ({ jilt: true, rude: 1 })) }, // stops, has a look, drives on
  { name: 'out you get', w: 2.4, go: (S) => { const q = me(S); if (!q.pass || q.own) return false; atTheLight(S, .8); return letOut(S, { q, rude: 1, early: true, hold: .72, open: S.r() < .4 ? 1.4 : 0 }); } },
  { name: 'three lanes', w: 4, go: (S) => { // from one kerb to the other in one go, for no visible reason, and back again
    const q = me(S); if (q.own) return false; atTheLight(S, .7); let n = 0, next = 6; q.push = 1.3; event(S, (s, c) => { if (c < next || q.lat || q.own) return c > 26; const to = q.lane === 0 ? 2 : q.lane === 2 ? 0 : s.r() < .5 ? 0 : 2; if (s.change(q, to, c, 1, 15)) { n++; next = c + 3; if (s.r() < .6) s.say(q, 'seatPhone', c, 2.4); for (const k of s.q) if (k !== q && k.z < q.z && q.z - k.z < 13 && c > k.quiet && s.r() < .7) { s.flash(k, c + .5, 3); s.say(k, s.r() < .5 ? 'seatFist' : 'seatHonk', c + .6); k.cap = Math.min(k.cap, 3); k.soon = c + 1; } } else next = c + .3; for (const k of s.q) if (k.soon && c > k.soon) { k.cap = 99; k.soon = 0; } return n >= 2 || c > 26; });
    event(S, (s, c) => { for (const k of s.q) if (k.soon && c > k.soon) { k.cap = 99; k.soon = 0; } return c > 34; }); return true; } },
  { name: 'between them', w: 4, go: (S) => { // where there are two lanes there is surely room for a third: mirrors in, and through
    const q = me(S); if (q.own || q.lane === 2) return false; atTheLight(S, .9); let u = 0, t = 0; const gap = -2.62, sides = [];
    event(S, (s, c) => {
      if (u === 0) {
        if (c > 14) return true; if (c < 5 || q.lat || q.own || q.v < 2 || s.front(q) < s.L - 8) return false; sides.length = 0; for (const k of s.q) if (k !== q && k.lane < 2 && k.z > q.z - 5 && k.z < q.z + 25) { if (k.lat || k.own || k.c.key === 'bus' || k.v < 1.5) return false; sides.push(k); } if (!sides.length) return true;
        q.own = { squeeze: true }; for (const k of sides) { k.keep = true; s.shift(k, k.lane === 0 ? -5.06 : -.18, 8); if (s.r() < .6) s.say(k, s.r() < .5 ? 'seatPalm' : 'seatFist', c + s.r()); if (s.r() < .5) s.flash(k, c + .4 + s.r(), 2); } u = 1; t = c; return false;
      }
      if (u === 1) { q.fold = c + 1; q.cap = 3; if (sides.every((k) => !k.lat)) { s.shift(q, gap, 10); q.cap = 99; q.push = 1.45; for (const k of sides) k.cap = 4.4; u = 2; } else if (c > t + 6) { for (const k of sides) k.keep = false; q.cap = 99; q.own = null; return true; } return false; }
      if (u === 2) { // through
        q.fold = c + .8; if (!q.said && !q.lat) { q.said = true; lean(s, q, c, 2.5); } const past = sides.every((k) => s.tail(q) > s.front(k) + 1.2), late = s.front(q) > s.M - 26 || c > 20;
        if (past || late) for (const l of [q.lane, 1 - q.lane]) if (s.room(q, laneX(l) + q.c.off, 1.0, 3)) { q.lane = l; s.shift(q, laneX(l) + q.c.off, 9); u = 3; for (const k of sides) { k.keep = false; k.cap = 99; } break; } if (u === 2 && late) { q.cap = 2.2; for (const k of sides) k.cap = Math.max(.6, k.cap - .05); } return false;
      }
      if (q.lat) return false; q.own = null; q.push = 1.2; q.cap = 99; for (const k of sides) { k.keep = false; k.cap = 99; } return true;
    }); return true; } },
  { name: 'in your mirror', w: 4, go: (S) => { // so close that you can read the plate, and lights, and lights
    const q = me(S); if (q.own) return false; atTheLight(S, .5 + S.r() * .5); let next = 5; event(S, (s, c) => { if (c < next) return c > 22; s.ahead(q); if (s.gj && s.g < 9 && q.v > .8) { s.flash(q, c, 3); const w = s.r(); if (w < .3) s.say(q, 'seatPalm', c); else if (w < .55) s.say(q, 'seatFist', c); const k = s.gj; if (c > k.quiet && s.r() < .5) s.say(k, k.c.calm > .5 ? 'seatLookBack' : 'seatPalm', c + .7); next = c + 2 + s.r(); } else next = c + .4; return c > 22; }); return true; } },
  { name: 'one arm on the horn', w: 3, go: (S) => { // at red, at everybody
    atTheLight(S, 1); const q = me(S); let next = 24.8 + S.r() * 4, n = 0; event(S, (s, c) => { if (c < next) return c > 43; if (q.stood < 1) { next = c + .5; return false; } lean(s, q, c, 2.5 + s.r() * 1.8); n++; for (const k of s.q) if (k !== q && Math.abs(k.z - q.z) < 11 && c > k.quiet && s.r() < .35) s.say(k, s.r() < .5 ? 'seatLookBack' : 'seatPalm', c + 1 + s.r()); next = c + 5 + s.r() * 6; return n > 2 || c > 42; }); return true; } },
  { name: 'inching', w: 3, go: (S) => { // half a metre. And half a metre
    atTheLight(S, 0); const q = me(S), most = S.b === 8 ? 1.4 : 2.8; let next = 27 + S.r() * 3; event(S, (s, c) => { if (c > next && c < 42) { q.over = Math.min(most, q.over + .5 + s.r() * .4); next = c + 1.6 + s.r() * 3; if (s.r() < .3) s.say(q, 'seatPalm', c); } return c > 46; }); return true; } },
  { name: 'gets out to complain', w: 1.8, go: (S) => { // half the street has to hear it
    atTheLight(S, .2); const q = me(S); event(S, (s, c) => { if (c < 25.5) return false; if (c > 30 || q.own || q.lane > 1) return true; if (q.stood < 1.5) return false; const end = c + 8 + s.r() * 4; if (!quietBeside(s, q.x + 1.5, q.z, c, end + 1)) return true; q.own = {}; q.special = true; const k = s.track({ type: 'driver', i: q.i, s: 1, d: 0, who: q.c.who, t: s.t0 + c + .2, end: s.t0 + end, seed: Math.floor(s.r() * 1e6), angry: true }); s.door(q, 0, c + .1, end - .8, k); s.flash(q, c, 2); event(s, (w, u) => { if (u < end + .3) { q.stop = w.front(q); return false; } q.special = false; q.stop = null; q.own = null; return true; }); return true; }); return true; } },
  { name: 'waits on the wrong side of the kerb', w: 2, go: (S) => { // no fare in sight: stops dead beside the pavement, hazards on, and looks
    const q = me(S); if (q.own || q.pass || q.lane === 1) return false; atTheLight(S, .8); const side = q.lane === 0 ? -1 : 1, z = S.L + 40 + S.r() * 9, x = side < 0 ? -5.32 : 4.32; let t = -1, out = false; const T = 4 + S.r() * 4; q.own = {};
    event(S, (s, c) => { const left = z - q.z; if (t < 0) { if (c > 24 || left < -2) { q.stop = null; q.own = null; q.hazard = false; return true; } if (left < 30) q.stop = z + q.hl; if (!q.in && !q.lat && left < 11 && left > 3) { q.in = true; s.shift(q, x, left - .6); } if (q.v < .05 && q.in && !q.lat) { t = c; q.special = true; q.hazard = true; lean(s, q, c, 2); } return false; }
      if (c - t < T) return false; q.hazard = false; if (!out && s.room(q, laneX(q.lane) + q.c.off, .8, 2)) { out = true; q.stop = null; q.special = false; s.shift(q, laneX(q.lane) + q.c.off, 7); } if (out && !q.lat) { q.own = null; return true; } return false; }); return true; } },
];
