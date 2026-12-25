// NAMES IN THE PAVEMENT. Nine golden flagstones, each name exactly once. The tiles themselves never change;
// where they lie, and which of them have had a hard life, is dealt again every game by place(seed).
import * as THREE from 'three';
import { AVE, CURB, LANES, SLOPE, STREETS, crossZ, groundY } from '../layout.js';
import { Builder, FONT, mix, rng } from '../kit.js';
import { PAL, paint } from '../style.js';
import { FURNITURE } from './props.js';
import { STAIR_HALF, SUBWAYS } from './ground.js';

const NAMES = [['O Algo'], ['Jensen'], ['Joe Bart'], ['Jeroen', 'Overboekkoe'], ['De', 'Makkers'], ['Die', 'Groene'], ['Die', 'Paarse'], ['Mikados'], ['centje']];
const FLAG = 1.5, HALF = .736, LIFT = .013; // one flagstone of the pavement grid, set just inside its joints
const TAU = Math.PI * 2, css = (hex) => '#' + hex.toString(16).padStart(6, '0');
const GOLD = mix(PAL.ochre, PAL.cab, .42), PALE = mix(PAL.lamp, PAL.cab, .30), DEEP = mix(PAL.ochre, PAL.umber, .45), CUT = mix(PAL.umber, PAL.ink, .55);
const STONE = mix(PAL.oxblood, PAL.ink, .42), SHADE = mix(PAL.oxblood, PAL.ink, .68), CHIPS = [PAL.rust, PAL.sand, PAL.oxblood, PAL.umber, PAL.bone];

// ---------------------------------------------------------------- where a tile may lie

function laneGap(x, z) {
  let best = 1e9;
  for (const [, p] of LANES) for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], dx = p[i][0] - ax, dz = p[i][1] - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * k, z - az - dz * k));
  }
  return best;
}
/** The plaza has small pavers instead of flagstones. */
function onPavers(x, z) {
  const north = STREETS.find((s) => s.n === 47).z, south = STREETS.find((s) => s.n === 42).z; if (z < north || z > south) return false;
  return x < 0 ? x < -10.6 && x > SLOPE * z - 8.7 : x > 9.8 && x < SLOPE * z + 8.7;
}
function spots(collide) {
  const out = [], p = { x: 0, z: 0 };
  for (let i = -46; i < 46; i++) for (let j = -150; j < 150; j++) {
    const x = (i + .5) * FLAG, z = (j + .5) * FLAG, cross = STREETS.some((s) => crossZ(s).some((c) => Math.abs(z - c) < .8)) && (x < AVE.x0 || x > AVE.x1), lane = laneGap(x, z) < 1.9;
    if (!cross && !lane) continue;
    let ok = true;
    for (let a = -1; a <= 1 && ok; a += 2) for (let b = -1; b <= 1 && ok; b += 2) {
      const e = .75 + .95; // clear of kerbs and the ribbed pads at the crossings
      ok = groundY(x + a * e, z + b * e) === CURB && !onPavers(x + a * .75, z + b * .75);
    }
    if (!ok || SUBWAYS.some((s) => Math.abs(x - s.x) < STAIR_HALF + 1.1 && z > s.z0 - 1.1 && z < s.z1 + 1.1)) continue;
    if (FURNITURE.some((f) => Math.hypot(f.x - x, f.z - z) < (f.r || .5) + .9)) continue;
    p.x = x; p.z = z; collide.resolve(p, 1); if (Math.abs(p.x - x) + Math.abs(p.z - z) > 1e-4) continue;
    out.push({ x, z, side: cross && !lane });
  }
  return out;
}
/** Nine of them, as far apart as the map allows. */
function deal(all, n, rnd) {
  const list = all.slice(); for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = list[i]; list[i] = list[j]; list[j] = t; }
  for (let gap = 72; ; gap *= .88) {
    const got = []; for (const s of list) { if (got.every((g) => Math.hypot(g.x - s.x, g.z - s.z) >= gap)) got.push(s); if (got.length === n) return got; }
    if (gap < 2) return got;
  }
}

// ---------------------------------------------------------------- one tile, drawn S x S pixels

const POINTS = Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * TAU / 10, q = i % 2 ? .455 : 1; return [Math.cos(a) * q, Math.sin(a) * q]; });
function star(g, x, y, r) { POINTS.forEach(([a, b], i) => (i ? g.lineTo(x + a * r, y + b * r) : g.moveTo(x + a * r, y + b * r))); g.closePath(); }
/** Cut into the metal: shadow on the upper edge, light caught on the lower one. */
function carve(g, S, draw) {
  const o = S * .0035; g.save(); g.translate(0, o); g.fillStyle = g.strokeStyle = css(PALE); draw(); g.restore();
  g.fillStyle = g.strokeStyle = css(CUT); draw();
}
function drawTile(g, S, name, harm, rnd) {
  const u = (v) => v * S, pick = (a, b) => a + (b - a) * rnd();
  g.fillStyle = css(GOLD); g.fillRect(0, 0, S, S);
  const sheen = g.createLinearGradient(0, 0, S, S); sheen.addColorStop(0, css(mix(GOLD, PALE, .55))); sheen.addColorStop(.5, css(GOLD)); sheen.addColorStop(1, css(mix(GOLD, DEEP, .45)));
  g.globalAlpha = .8; g.fillStyle = sheen; g.fillRect(0, 0, S, S);
  g.lineWidth = Math.max(1, u(.0014)); // brushed along one direction
  for (let i = 0; i < 260; i++) { const y = rnd() * S, x = rnd() * S; g.globalAlpha = pick(.03, .10); g.strokeStyle = css(rnd() < .5 ? PALE : DEEP); g.beginPath(); g.moveTo(x, y); g.lineTo(x + u(pick(.1, .5)), y); g.stroke(); }
  g.globalAlpha = 1;

  // Two fine rules round the edge, the heavier one outside.
  g.lineJoin = 'miter';
  carve(g, S, () => { g.lineWidth = u(.012); g.strokeRect(u(.045), u(.045), u(.91), u(.91)); g.lineWidth = u(.004); g.strokeRect(u(.068), u(.068), u(.864), u(.864)); });

  // The star is poured terrazzo in a brass rim, every point folded down its middle so one half sits in shade.
  const cx = u(.5), cy = u(.535), R = u(.43);
  g.save(); g.beginPath(); star(g, cx, cy, R); g.clip();
  g.fillStyle = css(STONE); g.fillRect(0, 0, S, S);
  for (let i = 0; i < 10; i += 2) { // the same half of every point, all the way round
    const a = POINTS[i], b = POINTS[i + 1]; g.fillStyle = css(SHADE);
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + a[0] * R, cy + a[1] * R); g.lineTo(cx + b[0] * R, cy + b[1] * R); g.closePath(); g.fill();
  }
  for (let i = 0; i < 620; i++) { // stone chips, small and quiet
    const x = cx + pick(-R, R), y = cy + pick(-R, R), r = u(pick(.0016, .0046)), a = rnd() * TAU; g.globalAlpha = pick(.25, .6); g.fillStyle = css(CHIPS[Math.floor(rnd() * CHIPS.length)]);
    g.beginPath(); for (let k = 0; k < 4; k++) { const t = a + k * TAU / 4 + pick(-.4, .4), q = r * pick(.7, 1.3); g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q); } g.closePath(); g.fill();
  }
  g.restore(); g.globalAlpha = 1;
  const rim = (o, col, w) => { g.strokeStyle = css(col); g.lineWidth = u(w); g.beginPath(); star(g, cx + o, cy + o, R); g.stroke(); };
  rim(u(.004), CUT, .017); rim(0, PALE, .013);

  // The name runs straight across: cut dark into the gold, inlaid in brass where it passes over the star.
  const TALL = 1.24; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const width = (t, px) => { g.font = `800 ${px}px ${FONT}`; return g.measureText(t).width; };
  const size = (t, most) => Math.min(most, u(.78) / width(t, 100) * 100);
  const rows = name.length > 1 ? [[name[0], size(name[0], u(.155)), u(.515)], [name[1], size(name[1], u(.175)), u(.715)]] : [[name[0], size(name[0], u(.235)), u(.635)]];
  const words = (dx, dy) => { for (const [t, px, y] of rows) { g.save(); g.translate(u(.5) + dx, y + dy); g.scale(1, TALL); g.font = `800 ${px}px ${FONT}`; g.fillText(t, 0, 0); g.restore(); } };
  const e = u(.0035);
  g.save(); g.beginPath(); g.rect(0, 0, S, S); star(g, cx, cy, R); g.clip('evenodd'); g.fillStyle = css(PALE); words(0, e); g.fillStyle = css(STONE); words(0, 0); g.restore();
  g.save(); g.beginPath(); star(g, cx, cy, R); g.clip(); g.fillStyle = css(CUT); words(e * 1.3, e * 1.6); g.fillStyle = css(PALE); words(0, 0); g.restore();

  // Feet and weather: every tile a little, the unlucky ones a lot.
  for (let i = 0, n = 5 + harm * 12; i < n; i++) {
    const x = rnd() * S, y = rnd() * S, r = u(pick(.06, .22)), d = g.createRadialGradient(x, y, 0, x, y, r); d.addColorStop(0, css(CUT)); d.addColorStop(1, css(CUT) + '00');
    g.globalAlpha = pick(.05, .10 + harm * .14); g.fillStyle = d; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0, n = 4 + harm * 26; i < n; i++) {
    const x = rnd() * S, y = rnd() * S, a = rnd() * TAU, l = u(pick(.03, .16)); g.globalAlpha = pick(.12, .3); g.strokeStyle = css(rnd() < .6 ? CUT : PALE); g.lineWidth = Math.max(1, u(pick(.001, .003)));
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  g.globalAlpha = 1; if (harm <= 0) return;

  // Cracks run out from one blow near the rim; the plate has come away in chips along them.
  const side = rnd() * TAU, hx = u(.5 + Math.cos(side) * .36), hy = u(.5 + Math.sin(side) * .36), arms = 2 + Math.round(harm * 3), gaps = [];
  for (let k = 0; k < arms; k++) {
    let a = side + Math.PI + (k - (arms - 1) / 2) * (TAU / arms) * .8 + pick(-.25, .25), x = hx, y = hy; const pts = [[x, y]], n = 4 + Math.round(harm * 6);
    for (let i = 0; i < n; i++) { a += pick(-.42, .42); const l = u(pick(.04, .10)); x += Math.cos(a) * l; y += Math.sin(a) * l; pts.push([x, y]); if (x < 0 || y < 0 || x > S || y > S) break; }
    const trail = (o, col, w) => { g.strokeStyle = css(col); g.lineCap = 'round'; for (let i = 1; i < pts.length; i++) { g.lineWidth = Math.max(1, u(w) * (1 - (i - 1) / pts.length * .75)); g.beginPath(); g.moveTo(pts[i - 1][0] + o, pts[i - 1][1] + o); g.lineTo(pts[i][0] + o, pts[i][1] + o); g.stroke(); } };
    trail(u(.0035), PALE, .006); trail(0, CUT, .0075);
    if (rnd() < harm) gaps.push([...pts[Math.min(pts.length - 1, 1 + Math.floor(rnd() * 3))], pick(.012, .028)]);
  }
  const corner = Math.floor(rnd() * 4); if (harm > .45) gaps.push([corner % 2 ? S : 0, corner > 1 ? S : 0, pick(.07, .07 + harm * .07)]);
  if (harm > .75) { const e = pick(.25, .75); gaps.push([rnd() < .5 ? 0 : S, u(e), pick(.04, .075)]); }
  for (const [x, y, r] of gaps) {
    const n = 9, R = Array.from({ length: n }, () => pick(.72, 1.2)), shape = (k) => { g.beginPath(); for (let i = 0; i < n; i++) { const a = i / n * TAU; g.lineTo(x + Math.cos(a) * u(r) * R[i] * k, y + Math.sin(a) * u(r) * R[i] * k); } g.closePath(); };
    g.fillStyle = css(DEEP); shape(1.22); g.fill(); g.globalCompositeOperation = 'destination-out'; shape(1); g.fill(); g.globalCompositeOperation = 'source-over'; // the old flagstone shows through
  }
}

// ----------------------------------------------------------------

export function build(ctx) {
  const S = ctx.low ? 512 : 768, cv = document.createElement('canvas'); cv.width = cv.height = S * 3;
  const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), paint({ map: tex, alphaTest: .5 })); mesh.name = 'fame'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.visible = false;
  let all = null;
  /** Deal the nine tiles anew. Same seed, same street, so a party sees the same thing. */
  ctx.fame = { spots: [], place(seed) {
    all ||= spots(ctx.collide); const rnd = rng((seed >>> 0) || 1), where = deal(all, NAMES.length, rnd), b = new Builder();
    // Three or four battered ones, the rest only worn.
    const order = NAMES.map((_, i) => i); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
    const harm = NAMES.map(() => 0), hurt = 3 + (rnd() < .5 ? 1 : 0); for (let i = 0; i < hurt; i++) harm[order[i]] = [1, .7, .45, .25][i];
    g.clearRect(0, 0, S * 3, S * 3); b.paint(0xffffff, { gloss: .34 }); this.spots = [];
    where.forEach(({ x, z, side }, i) => {
      const c = i % 3, r = Math.floor(i / 3); g.save(); g.translate(c * S, r * S); g.beginPath(); g.rect(0, 0, S, S); g.clip(); drawTile(g, S, NAMES[i], harm[i], rnd); g.restore();
      const e = 2 / (S * 3), u0 = c / 3 + e, u1 = (c + 1) / 3 - e, v1 = 1 - r / 3 - e, v0 = 1 - (r + 1) / 3 + e, uv = [[u0, v1], [u0, v0], [u1, v0], [u1, v1]];
      const k = (side ? 1 : 0) + (rnd() < .5 ? 2 : 0), y = CURB + LIFT; // reads along the pavement, one way or the other
      const v = [[-HALF, -HALF], [-HALF, HALF], [HALF, HALF], [HALF, -HALF]].map(([dx, dz], n) => b.vert(x + dx, y, z + dz, 0, 1, 0, b.c, uv[(n + k) % 4]));
      b.tri(v[0], v[1], v[2]); b.tri(v[0], v[2], v[3]); this.spots.push({ name: NAMES[i].join(' '), x, z });
    });
    mesh.geometry.dispose(); mesh.geometry = b.geometry(); mesh.visible = true; tex.needsUpdate = true;
  } };
  ctx.scene.add(mesh);
}
