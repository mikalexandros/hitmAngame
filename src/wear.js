// WHAT ELSE PEOPLE WEAR. Hats, hair and clothes that joined the wardrobe later; the first ones are in people.js, which hands over its tools (nothing is imported from it here).
//   hats     hat type -> (b, H, lod, col, trim, lift)          drawn in head units: chin 0, eyes .117, crown .2355
//   hair     hairStyle -> (b, H, lod, col, alt, hatted)        the same
//   behind   (b, D, H, W, lod, L)   long hair and braids that lie on the back, and a hood that is up: they belong to head, neck and chest at once
//   sweater  (b, D, L, lod, front)  cut 'pull': anything that goes on over the head
//   extras   (b, D, L, lod, front)  apron, work vest bands, tool belt, name card, guitar on the back, stethoscope, second row of buttons
import { PAL } from './style.js';
import { ring, mix } from './kit.js';

const PI = Math.PI, TAU = PI * 2, HALF = PI / 2;

export function wear(K) {
  const { curve, lerp, ss, bell, add, unit, worn, lock, patch, densify, strap, girth, neckRings, coatBody, hairShell, peak, aside, hood, CROWN, NAPE, SWEPT, LOOSE } = K, open = { capStart: false, capEnd: false };

  // ───────────────────────── hats ─────────────────────────
  /** A brim all the way round: out(a) wide, falling by drop(a), growing from the edge line. */
  function brim(b, form, edge, lod, out, drop, lift = 0) {
    const n = lod ? 12 : 32, at = (j, q, up) => { const a = j / n * TAU, p = form(a, edge(aside(a))[0] + .004), l = Math.hypot(p[0], p[2]) || 1, o = (out(a) + lift) * q + .004; return [p[0] + p[0] / l * o, p[1] - drop(a) * q ** 1.4 + up, p[2] + p[2] / l * o]; };
    const row = (q, up) => Array.from({ length: n }, (_, j) => at(j, q, up)); b.loft([row(0, .003), row(.5, .003), row(1, .0015), row(1, -.0015), row(.5, -.001), row(0, -.003)], open);
  }
  const ribbon = (b, f, col, g, h, n) => { b.paint(col); worn(b, f, CROWN, [[0, .004 + g], [0, .0125 + g], [1, .0135 + g], [1, .006 + g]], n, { top: (lo) => lo + h, capEnd: false }); };
  const hats = {
    bucket(b, H, lod, col, trim, g) { // soft cloth, the brim comes down all round
      const n = lod ? 10 : 30; b.paint(col); worn(b, H.form, CROWN, [[0, .002], [0, .009 + g], [.35, .013 + g], [.70, .016 + g], [.86, .017 + g], [1, .012 + g]].slice(lod ? 1 : 0), n); b.paint(trim); brim(b, H.form, CROWN, lod, () => .040, () => .026, g);
    },
    brim(b, H, lod, col, trim, g) { // felt: a high crown with a crease, a ribbon, the brim a little down in front
      const n = lod ? 12 : 30, dent = (d) => .012 * bell(d - .75, .40); b.paint(col);
      worn(b, H.form, CROWN, [[0, .002], [0, .009 + g], [.30, (d) => .012 + g - dent(d) * .2], [.58, (d) => .018 + g - dent(d)], [.80, (d) => .026 + g - dent(d) * .8], [.92, .027 + g], [1, .014 + g]].slice(lod ? 1 : 0), n);
      brim(b, H.form, CROWN, lod, (a) => .046 + .006 * Math.sin(a), (a) => .004 + .010 * Math.sin(a), g); ribbon(b, H.form, trim, g, .022, n);
    },
    sun(b, H, lod, col, trim, g) { // straw, wide and light
      const n = lod ? 12 : 30; b.paint(col); worn(b, H.form, CROWN, [[0, .002], [0, .010 + g], [.40, .016 + g], [.75, .022 + g], [.92, .021 + g], [1, .015 + g]].slice(lod ? 1 : 0), n);
      brim(b, H.form, CROWN, lod, (a) => .068 + (lod ? 0 : .003 * Math.sin(5 * a)), (a) => .012 + (lod ? 0 : .006 * Math.sin(3 * a + 1)), g); ribbon(b, H.form, trim, g, .020, n);
    },
    helmet(b, H, lod, col, trim, g) { // site helmet: hard shell clear of the head, three ribs, a short peak
      const n = lod ? 12 : 30, E = curve([[0, .172], [.8, .166], [1.4, .152], [2.2, .132], [PI, .122]]); b.paint(col, { gloss: .35 });
      worn(b, H.form, E, [[0, .004], [0, .020 + g], [.04, .024 + g], [.35, .027 + g], [.70, .027 + g], [1, .025 + g]].slice(lod ? 1 : 0), n); brim(b, H.form, E, lod, (a) => .024 + .022 * ss(.35, 1, Math.sin(a)), (a) => .003 + .006 * ss(.4, 1, Math.sin(a)), g + .004);
      if (!lod) for (const x of [-.026, 0, .026]) lock(b, [[x, .222, .078], [x, .252, .048], [x, .267 - Math.abs(x) * .15, 0], [x, .254, -.052], [x, .222, -.084]], .020, .010, 7);
      b.paint(trim); if (!lod) b.at({ y: .214, z: .1165 + g, rx: -.35 }, () => b.box({ w: .030, h: .018, d: .004, ch: .001 }));
    },
    turban(b, H, lod, col, trim) { // a long cloth in even layers, crossing over the brow
      const n = lod ? 12 : 30, E = curve([[0, .176], [.5, .166], [1.0, .146], [1.45, .112], [2.0, .094], [PI, .092]]), tones = [col, mix(col, trim, .16), mix(col, trim, .30)]; b.paint(col);
      worn(b, H.form, E, [[0, .003], [0, .013], [.10, .020], [.35, .031], [.62, .037], [.82, .035], [.94, .030], [1, .028]].slice(lod ? 1 : 0), n); if (lod) return;
      const on = (a, v, t) => { const p = H.form(a, v); return add(p, unit([p[0], p[1] - .125, p[2] + .01]), t); };
      for (let i = 4; i >= 0; i--) for (const s of [1, -1]) { // each layer starts low above one ear and passes the middle a little higher than the one before
        const y = .180 + i * .0105, rise = .020 + .012 * i; b.paint(tones[(i * 2 + (s > 0 ? 1 : 0)) % 3]);
        lock(b, [on(HALF + s * .20, y + .010, .026 + i * .0022), on(HALF - s * .25, y + .002, .027 + i * .0022), on(HALF - s * .75, y - rise * .35, .028 + i * .0020), on(HALF - s * 1.35, y - rise * .9 - .012, .028 + i * .0018), on(HALF - s * 2.05, y - rise - .020, .026 + i * .0015), on(HALF - s * 2.75, y - rise * .8 - .016, .023 + i * .001)], .036, .010, 9);
      }
    },
    chef(b, H, lod, col, trim, g) { // a cook's cap: a band, and soft folds above it
      const n = lod ? 12 : 32; b.paint(col); worn(b, H.form, CROWN, [[.10, .008 + g], [.30, .018 + g], [.48, (d, a) => .034 + g + (lod ? 0 : .003 * Math.cos(10 * a))], [.72, (d, a) => .043 + g + (lod ? 0 : .004 * Math.cos(10 * a))], [.90, .042 + g], [1, .032 + g]], n);
      b.paint(trim); worn(b, H.form, CROWN, [[0, .003], [0, .010 + g], [1, .0125 + g], [1, .004]], n, { top: (lo) => lo + .036, capEnd: false });
    },
    /** Round and low, without a brim. */
    round(b, H, lod, col, trim, g) { const n = lod ? 10 : 30, E = curve([[0, .184], [1.4, .172], [PI, .150]]); b.paint(col); worn(b, H.form, E, [[0, .002], [0, .008 + g], [.45, .014 + g], [.80, .022 + g], [.90, .021 + g], [1, .012 + g]].slice(lod ? 1 : 0), n); b.paint(trim); worn(b, H.form, E, [[0, .004], [0, .0105 + g], [1, .0125 + g], [1, .006]], n, { top: (lo) => lo + .012, capEnd: false }); },
    /** The cap the other way round. */
    back(b, H, lod, col, trim, g) {
      const f = (a, v) => { const p = H.form(a + PI, v); return [-p[0], p[1], -p[2]]; }, E = (d) => CROWN(PI - d), n = lod ? 10 : 30; // seen from behind, so that the peak grows where the nape is
      b.at({ ry: PI }, () => { b.paint(col); worn(b, f, E, [[0, .002], [0, .008 + g], [.25, .0135 + g], [.55, .0185 + g], [.80, .0190 + g], [.94, .0175 + g], [1, .0170 + g]].slice(lod ? 1 : 0), n); if (!lod) b.cyl({ r: .006, h: .005, y: .251 + g, z: .013, seg: 8, ch: .001 }); b.paint(trim); peak(b, f, E, .058, .008, lod); });
    },
    /** Band over the brow; the hair shows. */
    band(b, H, lod, col, trim) { b.paint(col); worn(b, H.form, curve([[0, .176], [1.0, .172], [1.6, .166], [PI, .150]]), [[0, .002], [0, .0145], [.5, .0175], [1, .0165], [1, .004]], lod ? 10 : 30, { top: (lo) => lo + .030, capEnd: false }); },
    /** A knitted cap with a bobble. */
    bobble(b, H, lod, col, trim, g, plain) { plain(); b.paint(trim); b.ball({ r: .030, y: .277 + g, z: -.012, seg: lod ? 6 : 12, rows: lod ? 4 : 7 }); },
  };

  // ───────────────────────── hair ─────────────────────────
  /** Where the scalp is in a direction from the middle of the skull, and l above it. */
  const scalp = (H, dir, l = 0) => { const a = Math.atan2(dir[2], dir[0]), t = dir[1] / Math.hypot(dir[0], dir[2]); let lo = .002, hi = .2354; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2, p = H.form(a, m); if ((p[1] - .140) / Math.hypot(p[0], p[2] + .008) < t) lo = m; else hi = m; } const p = H.form(a, lo); return add(p, unit([p[0], p[1] - .140, p[2] + .008]), l); };
  const hair = {
    /** Braided close to the head in even rows, from the brow to the nape. */
    rows(b, H, lod, col, alt) {
      b.paint(mix(col, alt, .10)); hairShell(b, H.form, NAPE, (u) => .0020 + .0016 * ss(.02, .5, u), lod ? 10 : 30, lod ? [0, .5, 1] : [0, .2, .5, .8, 1]); if (lod) return;
      for (let i = -4; i <= 4; i++) {
        const q = i * .30, C = Math.cos(q), S = Math.sin(q), from = lerp(.62, 1.02, Math.abs(i) / 4), P = Array.from({ length: 8 }, (_, k) => { const e = lerp(from, PI + lerp(.42, .20, Math.abs(i) / 4), k / 7); return scalp(H, [S * (1 + .1 * Math.sin(e)), Math.sin(e) * C, Math.cos(e) * C], .0036); });
        b.paint(mix(col, alt, i % 2 ? .22 : .06), { gloss: .05 }); b.tube(P, (k) => .0052 * (1 - .45 * ss(.75, 1, k)) * ss(-.12, .06, k), 5);
      }
    },
    /** Short at the sides, even and high on top. */
    high(b, H, lod, col) { b.paint(col); hairShell(b, H.form, NAPE, (u, d) => .0024 + .030 * ss(.30, .62, u) - .010 * ss(.8, 1, u) + (lod ? 0 : .0016 * Math.cos(7 * d + 9 * u) * ss(.4, .7, u)), lod ? 10 : 30, lod ? [0, .35, .65, 1] : [0, .15, .28, .40, .52, .66, .82, 1]); },
    /** Locs to the collar. */
    locs(b, H, lod, col, alt) {
      b.paint(col); hairShell(b, H.form, lod ? LOOSE : SWEPT, (u, d) => (lod ? .013 : .0060) + .005 * ss(0, .4, u), lod ? 11 : 30, lod ? [0, .2, .6, 1] : [0, .2, .5, .8, 1]); if (lod) return;
      for (let i = 0; i < 21; i++) {
        const d = lerp(.92, TAU - .92, i / 20), a = HALF + d, r = aside(a), e = .5 + .5 * Math.sin(i * 5.3), top = scalp(H, [Math.cos(a), 1.15 + .5 * e, Math.sin(a)], .0075), mid = H.form(a, .150), low = lerp(.050, .012, ss(1.0, 1.9, r)) + .012 * e, h = H.form(a, .085), out = .013 + .005 * e, R = (p, o) => { const l = Math.hypot(p[0], p[2]); return [p[0] / l * o, 0, p[2] / l * o]; };
        b.paint(mix(col, alt, .10 + .30 * ((i * 7) % 5) / 4), { gloss: .04 }); b.tube([top, add([mid[0], .158, mid[2]], R(mid, out)), add([h[0], .100, h[2]], R(h, out + .003)), add([h[0], (low + .100) / 2, h[2]], R(h, out + .004)), add([h[0], low, h[2]], R(h, out + .001))], (k) => .0076 * (1 - .35 * ss(.8, 1, k)), 5);
      }
    },
    /** Long and open: the front of it; the rest lies on the back, see behind(). */
    long(b, H, lod, col, alt, hatted) {
      b.paint(col); hairShell(b, H.form, LOOSE, (u, d) => .0085 + .0035 * ss(.1, .6, u) + .004 * ss(1.2, 2.2, d) * ss(.7, .1, u), lod ? 11 : 30, lod ? [0, .2, .6, 1] : [0, .08, .2, .4, .6, .82, 1]); if (lod && hatted) return;
      const w = H.form(0, .118)[0] / .0715, tones = [mix(col, alt, .22), mix(col, alt, .42), mix(col, alt, .10)];
      const L = [[[[.010, .247, .030], [.044, .226, .052], [.074, .172, .042], [.088, .110, .022], [.088, .040, .008], [.078, -.030, -.006]], .042], [[[.006, .247, .028], [-.036, .230, .050], [-.071, .176, .042], [-.088, .112, .022], [-.088, .040, .008], [-.078, -.030, -.006]], .044], [[[.012, .247, -.010], [.060, .214, -.024], [.090, .140, -.030], [.095, .070, -.030], [.086, -.020, -.030]], .058], [[[.008, .247, -.012], [-.058, .214, -.026], [-.090, .140, -.030], [-.095, .070, -.030], [-.086, -.020, -.030]], .058]];
      L.forEach(([p, k], i) => { if (hatted ? i < 2 : !lod || i < 2) { b.paint(tones[i % 3], { gloss: .06 }); lock(b, (hatted ? p.slice(2) : p).map(([x, y, z]) => [x * w, y, z]), k, .0095, lod ? 4 : 8); } });
    },
    /** Combed back, for a braid that begins at the nape. */
    braid(b, H, lod, col, alt) { b.paint(col); hairShell(b, H.form, SWEPT, (u) => .0042 + .0045 * ss(0, .5, u), lod ? 10 : 30, lod ? [0, .4, .8, 1] : [0, .14, .34, .58, .84, 1]); if (!lod) { b.paint(mix(col, alt, .30), { gloss: .05 }); for (const s of [1, -1]) lock(b, [[s * .008, .246, .012], [s * .046, .226, -.010], [s * .070, .170, -.050], [s * .046, .110, -.094], [s * .010, .078, -.108]], .040, .008, 6); } },
  };

  /** Hair that reaches the coat, and hoods over the head. Weighted from the head through the neck to the chest, so it stays on the back while the face turns. */
  function behind(b, D, H, W, lod, L) {
    const T = D.top, rest = (y) => D.coat(-HALF, Math.min(y, T - .040))[2], s = D.headS * L.headK, skull = (v) => D.headZ + H.form(-HALF, Math.max(.04, v))[2] * s, zOf = (y) => { const a = skull((y - D.headY) / s) - .010, c = y > T + .06 ? 0 : (y > T - .04 ? D.collar.cz - D.collar.rz - .040 : rest(y) - .012), k = ss(T + .10, T + .015, y); return lerp(a, Math.min(a * .9 + c * .1, c), k); };
    const lie = (y) => W.neck(0, y), at = (x, y) => W.neck(x, y);
    if (L.hairStyle === 'long' && L.headscarf == null) {
      b.skin = at; const y0 = D.headY + .125 * s, y1 = T - (L.hairLen ?? .235), w0 = H.form(0, .118)[0] * s, m = lod ? 5 : 13, tone = [L.hair, mix(L.hair, L.hairAlt, .20)];
      const R = Array.from({ length: m + 1 }, (_, i) => { const k = i / m, y = lerp(y0, y1, k), z = zOf(y), w = lerp(w0 * .80, w0 * (1.28 - .44 * ss(.5, 1, k)), ss(0, .28, k)), t = lerp(.036, .012, ss(.10, .60, k)) * (1 - .55 * ss(.86, 1, k)) * (.25 + .75 * ss(-.02, .22, k)); return ring({ y, z: z - t * .45 + .030 * ss(.20, 0, k), rx: w, rz: t, n: lod ? 10 : 22, pow: 2.3 }).map((p, j, all) => { const a = j / all.length * TAU; return [p[0], p[1] - .020 * k * Math.cos(p[0] / w * 1.2) + (lod ? 0 : .004 * k * Math.sin(7 * a)), p[2] - (lod ? 0 : .0030 * Math.cos(9 * a) * ss(0, .3, k))]; }); });
      b.paint(L.hair, { gloss: .05 }).loft(R, { colorAt: (i, j) => (j % 5 === 2 ? tone[1] : null) });
    }
    if (L.hairStyle === 'braid' && L.headscarf == null) {
      b.skin = lie; const y0 = D.headY + .085 * s, y1 = T - (L.hairLen ?? .27), m = lod ? 5 : 22, thick = (k) => .023 * (1 - .34 * k) * (lod ? 1 : .86 + .22 * Math.abs(Math.sin(k * PI * 6.5))) * ss(-.10, .05, k);
      b.paint(mix(L.hair, L.hairAlt, .16), { gloss: .05 }).loft(Array.from({ length: m + 1 }, (_, i) => { const k = i / m, y = lerp(y0, y1, k), r = thick(k) * (lod ? 1 : 1); return ring({ x: lod ? 0 : .0045 * Math.sin(k * PI * 13), y, z: zOf(y) - r * .62, rx: r, rz: r * .72, n: lod ? 6 : 10 }); }));
      if (!lod) { const y = y1 + .012; b.paint(L.tieCol ?? PAL.ink); b.loft([[-.006, .013], [-.004, .0185], [.004, .0185], [.006, .013]].map(([h, r]) => ring({ y: y + h, z: zOf(y) - .012, rx: r, rz: r * .8, n: 10 }))); b.paint(L.hair); lock(b, [[0, y1 + .006, zOf(y1) - .012], [.002, y1 - .022, zOf(y1 - .02) - .012], [0, y1 - .052, zOf(y1 - .05) - .006]], .034, .014, 4); }
    }
    if (L.hoodUp != null) { // over the head, open for the face, gathered into the collar
      const n = lod ? 11 : 30, edge = curve([[0, .196], [.45, .186], [.80, .150], [1.02, .090], [1.14, .040], [1.24, .004], [PI, 0]]), q = D.collar.rx / .0745, c = D.collar.cz; b.paint(L.hoodUp); b.skin = W.head;
      b.at({ y: D.headY, z: D.headZ, s }, () => worn(b, H.form, edge, lod ? [[0, .001], [0, .017], [.45, .024], [.8, .026], [1, .026]] : [[0, .001], [0, (d) => .015 + .016 * ss(1.3, 2.6, d)], [.04, (d) => .0195 + .014 * ss(1.3, 2.6, d)], [.10, (d) => .0185 + .014 * ss(1.3, 2.6, d)], [.3, (d) => .023 + .010 * ss(1.3, 2.6, d)], [.6, .027], [.8, .028], [.92, (d) => .027 + .012 * ss(1.4, 3, d)], [1, .026]], n));
      b.skin = W.neck; const F = [[-.030, .104, .102, -.004], [-.012, .104, .106, -.006], [.006, .101, .109, -.008], [.024, .098, .111, -.008], [.042, .096, .112, -.006], [.064, .092, .110, -.002], [.062, .070, .084, .004]];
      b.loft((lod ? F.filter((_, i) => i % 2 === 0) : F).map(([h, rx, rz, z]) => ring({ y: T + h, z: c + z, rx: rx * q, rz: rz * q, n: lod ? 9 : 24, dy: (px, pz) => (pz < 0 ? -pz * .24 : -pz * .16) * ss(-.02, .05, h) })), open);
    }
  }

  // ───────────────────────── clothes ─────────────────────────
  /** neck: 'crew', 'roll', 'vee', 'hood'. band = ribs at hem, neck and cuffs; pouch = pocket for both hands. */
  function sweater(b, D, L, lod, front) {
    const hi = !lod, T = D.top, { rx, cz } = D.collar, q = rx / .0745, y = D.hipY, n = lod ? 9 : 20, rib = L.band ?? mix(L.cloth, PAL.ink, .12), kind = L.scarf != null ? null : L.collar ?? 'crew', turn = (rows, tip = .24) => neckRings(b, rows.map(([v, r]) => [T + v, r * q]), cz, tip, n, open);
    coatBody(b, D, lod, L.cloth, L.lining, L);
    if (!L.straight) { b.paint(rib); girth(b, D, D.hem - .001, D.hem + .044, .0050, lod); }
    if (kind === 'vee') {
      b.paint(L.under ?? mix(L.skin, PAL.umber, .05)); patch(b, front, densify([[0, T - .150], [.044 * q, T - .050], [.046 * q, T - .016], [-.046 * q, T - .016], [-.044 * q, T - .050]], hi ? .03 : 9), { off: .0035, th: .007, bevel: 0, inner: hi ? [.5] : [] });
      b.paint(rib); for (const s of [1, -1]) b.at({ sx: s }, () => patch(b, front, densify([[-.006, T - .158], [.004, T - .162], [.058 * q, T - .056], [.066 * q, T - .012], [.050 * q, T - .010], [.044 * q, T - .052]], hi ? .03 : 9), { off: .0075, th: .010, bevel: .002 }));
      turn([[-.030, .079], [-.006, .0765], [.004, .0725], [-.004, .067], [-.030, .066]], .30);
    } else if (kind === 'roll') { b.paint(rib); turn([[-.028, .078], [-.004, .0735], [.012, .0670], [.018, .0695], [.040, .0690], [.046, .0650], [.040, .0580], [.010, .0560]], .16); }
    else if (kind === 'hood') { b.paint(L.under ?? L.cloth); turn([[-.030, .068], [.006, .066], [.012, .0625], [.004, .058]], .22); if (L.hoodUp == null) { b.paint(L.hoodCol ?? L.cloth); hood(b, D, lod); } if (hi) { b.paint(L.cord ?? PAL.bone); for (const s of [1, -1]) { const p = (u, v, o) => add(front(u, v), [0, 0, 1], o); b.tube([p(s * .030, T - .050, .012), p(s * .034, T - .085, .010), p(s * .037, T - .150, .009), p(s * .036, T - .176, .010)], .0030, 5); } } }
    else if (kind) { b.paint(rib); turn([[-.034, .080], [-.012, .0775], [.004, .0715], [.007, .0675], [.001, .0625], [-.020, .0600]]); }
    if (L.pouch) { b.paint(mix(L.cloth, PAL.ink, .10)); patch(b, front, densify([[-.112 * q, y + .055], [.112 * q, y + .055], [.112 * q, y + .110], [.074 * q, y + .190], [-.074 * q, y + .190], [-.112 * q, y + .110]], hi ? .035 : 9), { off: .0095, th: .013, bevel: .0025, inner: hi ? [.6] : [], puff: .003 }); }
  }

  const onChest = (D) => { const q = D.shoulder[0] / .194, T = D.top; return { q, h: (v) => T - (1.52 - v) * (q < .9 ? .93 : 1) }; };
  function extras(b, D, L, lod, front) {
    const hi = !lod, { q, h } = onChest(D), T = D.top, y = D.hipY, fine = lod ? 9 : .045;
    if (L.waist != null) { b.paint(L.waistCol ?? mix(L.cloth, PAL.ink, .14)); girth(b, D, L.waist - .004, L.waist + (L.waistBand ?? .018), .0062, lod); } // where the upper piece ends over the skirt
    if (L.bands != null) { // reflecting bands of a work vest
      b.paint(L.bands, { gloss: .5 }); girth(b, D, y + .110, y + .145, .0078, lod); if (hi) girth(b, D, y + .195, y + .225, .0078, lod);
      for (const s of [1, -1]) strap(b, D.coat, [[.096, 1.130, false], [.100, 1.300, false], [.108, 1.440, false], [.116, 1.500, true], [.114, 1.440, true], [.108, 1.300, true], [.104, 1.130, true]].map(([x, v, f]) => [s * x * q, h(v), f]), .014 * q, .0078, lod);
    }
    if (L.tools) { // belt with pouches at both hips
      b.paint(PAL.umber, { gloss: .15 }); girth(b, D, y + .040, y + .085, .013, lod); if (hi) { b.paint(PAL.steel, { gloss: .5 }); patch(b, front, [[-.020, y + .046], [.020, y + .046], [.020, y + .080], [-.020, y + .080]], { off: .019, th: .008, bevel: .003 }); }
      for (const s of [1, -1]) b.at({ sx: s }, () => { b.paint(mix(PAL.umber, PAL.camel, .30)); patch(b, front, densify([[.068, y - .062], [.128, y - .054], [.134, y + .056], [.066, y + .052]], fine), { off: .042, th: .046, bevel: .006, puff: .004 }); if (hi && s > 0) { b.paint(PAL.ochre, { gloss: .2 }); patch(b, front, [[.082, y + .040], [.096, y + .041], [.096, y + .094], [.082, y + .092]], { off: .034, th: .014, bevel: .002 }); } });
    }
    if (L.apron != null) { // bib, bow behind the neck, tied round the waist
      const y0 = D.hem + .012, y1 = h(1.355); b.paint(L.apron); patch(b, front, densify([[-.116 * q, y0], [.116 * q, y0], [.120 * q, y + .150], [.080 * q, y1], [-.080 * q, y1], [-.120 * q, y + .150]], lod ? 9 : .040), { off: .0135, th: .017, bevel: .002, inner: hi ? [.9, .78, .64, .5, .34, .17] : [.66, .33] });
      b.paint(mix(L.apron, PAL.ink, .22)); girth(b, D, y + .142, y + .160, .0155, lod); for (const s of [1, -1]) strap(b, D.coat, [[s * .074 * q, y1 - .012, true], [s * .084 * q, h(1.440), true], [s * .092 * q, h(1.485), true]], .009, .0125, lod);
      if (hi) { b.paint(mix(L.apron, PAL.ink, .10)); patch(b, front, densify([[-.075 * q, y + .020], [.075 * q, y + .020], [.075 * q, y + .110], [-.075 * q, y + .110]], .05), { off: .0172, th: .009, bevel: .002 }); }
    }
    if (L.card != null) { // name card on a ribbon
      const v = h(1.215); b.paint(L.card); for (const s of [1, -1]) strap(b, D.coat, [[s * .066 * q, T - .034, true], [s * .070 * q, h(1.420), true], [s * .036 * q, h(1.310), true], [s * .006, v + .035, true]], .0060, .0115, lod);
      b.paint(PAL.white, { gloss: .2 }); patch(b, front, [[-.030, v - .046], [.030, v - .046], [.030, v + .036], [-.030, v + .036]], { off: .0165, th: .008, bevel: .001 }); if (hi) { b.paint(mix(PAL.denim, PAL.steel, .4)); patch(b, front, [[-.020, v - .010], [.004, v - .010], [.004, v + .022], [-.020, v + .022]], { off: .0175, th: .003, bevel: 0 }); }
    }
    if (L.stetho) { b.paint(PAL.soot, { gloss: .3 }); for (const s of [1, -1]) strap(b, D.coat, [[s * .070 * q, T - .030, true], [s * .082 * q, h(1.440), true], [s * .066 * q, h(1.340), true], [s * .050 * q, h(s > 0 ? 1.255 : 1.215), true]], .0058, .0130, lod); b.paint(PAL.steel, { gloss: .6 }); const p = front(.050 * q, h(1.243)); b.at({ x: p[0], y: p[1], z: p[2] + .006, rx: HALF }, () => b.lathe([[.018, 0], [.019, .008], [.014, .012], [.004, .013]], lod ? 6 : 12)); }
    if (L.buttons && hi) { b.paint(L.buttons, { gloss: .2 }); for (let i = 0; i < (L.apron != null ? 2 : 4); i++) for (const s of [1, -1]) { const u = s * .040 * q, v = h(1.455) - i * (L.apron != null ? .046 : .072); patch(b, front, Array.from({ length: 7 }, (_, k) => [u + Math.cos(k / 7 * TAU) * .0095, v + Math.sin(k / 7 * TAU) * .0095]), { off: .0105, th: .008, bevel: .002 }); } }
    if (L.guitar != null) { // soft case on the back, the neck past the right ear
      const z = D.coat(-HALF, h(1.30))[2] - .062, n = lod ? 10 : 22, B = [[-.02, .070, .030], [0, .125, .046], [.09, .165, .052], [.20, .155, .052], [.27, .118, .052], [.33, .122, .052], [.42, .112, .050], [.49, .060, .044], [.52, .038, .036], [.80, .036, .034], [.86, .046, .032], [.96, .040, .028], [.975, .024, .018]];
      b.paint(L.guitar, { gloss: .08 }); b.at({ x: .055 * q, y: y - .055, z, rz: .17, rx: .03 }, () => { b.loft((lod ? B.filter((_, i) => i % 2 === 0) : B).map(([v, rx, rz]) => ring({ y: v, rx, rz, n, pow: 2.8 }))); if (hi) { b.paint(mix(L.guitar, PAL.steel, .20)); b.loft([[.03, .085, .020], [.05, .100, .026], [.22, .092, .026], [.24, .078, .020]].map(([v, rx, rz]) => ring({ y: v, z: -.034, rx, rz, n, pow: 3.4 }))); } });
      b.paint(PAL.ink); for (const s of [1, -1]) strap(b, D.coat, [[.080, 1.350, false], [.104, 1.470, false], [.116, 1.500, true], [.120, 1.450, true], [.128, 1.330, true], [.152, 1.200, true], [.150, 1.130, false], [.110, 1.080, false]].map(([x, v, f]) => [s * x * q, h(v), f]), .017 * q, .0115, lod);
    }
  }
  return { hats, hair, behind, sweater, extras };
}
