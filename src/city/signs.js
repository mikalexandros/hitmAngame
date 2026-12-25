// THE SIGNS, v2. Every lit board in the square: coloured steel cabinets, screens that change and move, painted
// posters with neon and chasing bulbs, the running text bands and the curved corner screen.
// The adverts are finished pictures (ads.js); between them hangs cut-paper poster art drawn here from PAL.
import * as THREE from 'three';
import { PAL, U, GLSL_COMMON } from '../style.js';
import { BUILDINGS, DRUM, CURB } from '../layout.js';
import { Builder, FONT, mix } from '../kit.js';
import { take } from './ads.js';

const TAU = Math.PI * 2, PI = Math.PI;

// ---------------------------------------------------------------------------------------------
// PAPER. Every sheet is 100 units high, y down. Widths are in SIZE below.

const TONE = { ...PAL,
  fair: mix(PAL.skinB, PAL.cream, .38), fairLo: mix(PAL.skinA, PAL.rust, .30),
  tan: mix(PAL.skinA, PAL.skinB, .35), tanLo: mix(PAL.skinA, PAL.oxblood, .55),
  deep: mix(PAL.skinA, PAL.hairB, .70), deepLo: mix(PAL.hairB, PAL.hairA, .60),
  dark: mix(PAL.hairB, PAL.umber, .35), darkLo: mix(PAL.hairA, PAL.oxblood, .20),
  goldLo: mix(PAL.ochre, PAL.umber, .35), glassy: mix(PAL.copper, PAL.cream, .5), dusk: mix(PAL.navy, PAL.ink, .5), blush: mix(PAL.red, PAL.skinB, .55), shell: mix(PAL.cream, PAL.sand, .5),
};
const css = (c) => '#' + TONE[c].toString(16).padStart(6, '0');
const path = (d) => (typeof d === 'string' ? new Path2D(d) : d);

/** Tapered limb through [x, y, radius] points: arms, legs, fingers, scarves, cheese. */
function limbPath(pts) {
  const P = new Path2D(), n = pts.length, cr = (a, b, c, d, t) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < n - 1; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(n - 1, i + 2)], m = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / .5) + 1;
    for (let j = 0; j <= m; j++) { const t = j / m, x = cr(a[0], b[0], c[0], d[0], t), y = cr(a[1], b[1], c[1], d[1], t), r = Math.max(.15, cr(a[2], b[2], c[2], d[2], t)); P.moveTo(x + r, y); P.arc(x, y, r, 0, TAU); }
  }
  return P;
}

class Paper {
  constructor(g) { this.g = g; }
  /** Ground colour; no colour = leave a hole where the shader draws the sheet's moving pattern. */
  bg(c = null) { const g = this.g; g.save(); if (c) g.fillStyle = css(c); else g.globalCompositeOperation = 'destination-out'; g.fillRect(-20, -20, 340, 140); g.restore(); }
  fill(d, c, rule = 'nonzero') { this.g.fillStyle = css(c); this.g.fill(path(d), rule); }
  /** Same, with the thin offset shadow of a sheet of paper laid on another. */
  cut(d, c, rule = 'nonzero') { const g = this.g, p = path(d); g.save(); g.translate(.8, 1.1); g.fillStyle = 'rgba(25,27,32,.26)'; g.fill(p, rule); g.restore(); g.fillStyle = css(c); g.fill(p, rule); }
  clip(d, fn) { const g = this.g; g.save(); g.clip(path(d)); fn(); g.restore(); }
  /** Cut shape with a light side and a shadow side: the shadow is the shape itself slid by dx, dy, so the light strip is that wide. */
  shade(d, c, lo, dx, dy = 0) { const p = path(d), g = this.g; this.cut(p, c); g.save(); g.clip(p); g.translate(dx, dy); g.fillStyle = css(lo); g.fill(p); g.restore(); }
  /** dx, dy = which side of the limb the shadow lies on; how deep it goes follows the limb's own thickness. */
  limb(pts, c, lo = null, dx = 1.4, dy = .8) { const p = limbPath(pts); if (!lo) return this.cut(p, c); const k = pts.reduce((s, q) => s + q[2], 0) / pts.length * .95 / (Math.hypot(dx, dy) || 1); this.shade(p, c, lo, dx * k, dy * k); }
  at(x, y, s, fn, rot = 0, flip = false) { const g = this.g; g.save(); g.translate(x, y); g.rotate(rot); g.scale(flip ? -s : s, s); fn(); g.restore(); }
  oval(x, y, rx, ry, c, rot = 0) { const g = this.g; g.fillStyle = css(c); g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); g.fill(); }
  disc(x, y, r, c, lift = false) { const g = this.g; if (lift) { g.fillStyle = 'rgba(25,27,32,.26)'; g.beginPath(); g.arc(x + .8, y + 1.1, r, 0, TAU); g.fill(); } this.oval(x, y, r, r, c); }
  sector(x, y, r, a0, a1, c) { const g = this.g; g.fillStyle = css(c); g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, a0, a1); g.closePath(); g.fill(); }
  bar(x, y, w, h, c) { this.g.fillStyle = css(c); this.g.fillRect(x, y, w, h); }
  line(d, c, w, cap = 'round') { const g = this.g; g.strokeStyle = css(c); g.lineWidth = w; g.lineCap = cap; g.lineJoin = 'round'; g.stroke(path(d)); }
  /**
   * Lettering as a shape: exactly w wide and h tall, standing on baseline y. ex = [dx, dy, colour] pulls the letters
   * back into a solid block; skew leans them; rise tilts the baseline.
   */
  word(s, x, y, w, h, c, { ex = null, skew = 0, rise = 0, track = .05 } = {}) {
    const g = this.g; g.save(); g.font = `800 100px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const cap = g.measureText('H').actualBoundingBoxAscent || 72, adv = [...s].map((ch) => g.measureText(ch).width), gap = track * 100, W = adv.reduce((a, v) => a + v, 0) + gap * (s.length - 1);
    const pass = (ox, oy, style) => { g.save(); g.transform(1, rise, -skew, 1, x + ox, y + oy); g.scale(w / W, h / cap); g.fillStyle = style; let u = 0; for (let i = 0; i < s.length; i++) { g.fillText(s[i], u, 0); u += adv[i] + gap; } g.restore(); };
    if (ex) { const n = Math.max(1, Math.ceil(Math.max(Math.abs(ex[0]), Math.abs(ex[1])) / .3)); for (let i = n; i > 0; i--) pass(ex[0] * i / n, ex[1] * i / n, css(ex[2])); }
    pass(0, 0, css(c));
    g.restore();
  }
}

// ---------------------------------------------------------------------------------------------
// HEADS. One well-drawn profile looking right, about 110 high with neck to 142; the numbers push it into different people:
// n nose, l lips, c chin, b brow, o open mouth.
const profile = ({ n = 0, l = 0, c = 0, b = 0, o = 0 } = {}) => {
  const q = o * .4;
  return `M58 6C66 12 ${71 + b} 20 ${72.5 + b} 29C${74 + b} 34 ${74.5 + b} 38 72 42C72 46 ${78 + n * .5} 54 ${87 + n} 62C${89 + n} 65 ${86 + n * .7} 68 79.5 68.5C79 70 80 71.5 ${81 + l * .5} 73C${84 + l} 74 ${87 + l} 76 ${86 + l} 78.5C85 80 82.5 80.5 81.5 81`
    + (o ? `L71 81.5L${80 - q} ${82 + o * .8}` : '')
    + `C${84.5 + l - q} ${82 + o} ${86 + l - q} ${84 + o} ${84.5 + l - q} ${86.5 + o}C${82.5 - q} ${88.5 + o} ${79.5 - q} ${88.5 + o} ${79 - q} ${90.5 + o}C${81 + c - q} ${93 + o} ${82 + c - q} ${97 + o} ${80 + c - q} ${101 + o}C${77 + c * .5 - q} ${106 + o} ${70 - q} ${105 + o} 62 ${101 + o * .6}C60 112 60 124 66 142L16 142C20 120 18 100 10 84C-2 40 20 -2 58 6Z`;
};
/** Skin, one shadow plane, lips, nostril, eye and brow. Hair, hats and glasses go on top, sheet by sheet. */
function head(p, { skin, lo, lip = 'red', lid = null, eye = 'shut', brow = 'hairA', bw = 2.2, ear = true, ...f }) {
  const P = path(profile(f)), o = f.o || 0, l = f.l || 0, q = o * .4;
  p.cut(P, skin);
  p.clip(P, () => {
    p.fill('M42 0C50 26 47 44 54 56C59 66 51 78 57 88C62 97 62 100 62 104L62 146H-10V0Z', lo);
    p.fill(`M86 ${105 + o}C68 ${107 + o} 48 ${99 + o * .6} 33 76L4 84L10 146H80Z`, lo);
    p.fill('M79.5 68.5C76 69.5 73 68 73.5 64.5C76 66 79 66.5 84 66L88 70Z', lo);
  });
  if (o) p.fill(`M71 81.5L82 80.4L${80 - q} ${82 + o * .8}Z`, 'ink');
  p.fill(`M${81 + l * .5} 73C${84 + l} 74 ${87 + l} 76 ${86 + l} 78.5C85 80 82.5 80.5 81.5 81L69.5 82C73 79 77.5 75 ${81 + l * .5} 73Z`, lip);
  p.fill(`M${80 - q} ${81.5 + o * .8}C${84.5 + l - q} ${82 + o} ${86 + l - q} ${84 + o} ${84.5 + l - q} ${86.5 + o}C${83 - q} ${88.3 + o} ${80 - q} ${88.4 + o} ${79 - q} ${88 + o}C75 ${86.5 + o * .8} 72 ${84 + o * .3} 69.5 82Z`, lip);
  if (!o) p.line('M69.5 82L82 81', 'ink', .9);
  if (eye === 'shut') { p.fill('M55 46.5C58.5 39.5 67 39.5 70.5 46.5C67 51 60 51 55 46.5Z', lid || lo); p.line('M54.5 46.5C59 51.6 67 51.4 70.5 46.8M69 49.4L75 51.4M65.6 50.8L69 55', 'ink', 1.9); }
  if (eye === 'open') { p.fill('M56 47.5C61 42 67 42 71 44.6L69 50C64 51.6 60 50.4 56 47.5Z', 'white'); p.disc(67, 46.6, 3, 'ink'); p.line('M53.5 48C59 40.6 67 40.4 72 44', 'ink', 2.1); }
  if (brow) p.line(`M53 37C58.5 31.5 66 31 ${71.5 + (f.b || 0)} 35`, brow, bw);
  if (ear) { p.fill('M31 62C23 52 28 43 35 46C42 50 39 64 33 69C30 69 31 65 31 62Z', skin); p.line('M31 51C35 50 36 55 33.5 60', lo, 1.6); }
}

// ---------------------------------------------------------------------------------------------
// THE SHEETS. tint = colour thrown on the pavement; pan = drift; zoom = [from, to] share shown.
// fx = [pattern, centre x, centre y, colour, colour]: what the shader moves inside the holes left by bg().
// pic = a finished picture from /ads instead of a drawing; spare = the sheet that hangs in its place when it did not load;
// keep = which part survives a crop (0 left/top, .5 middle, 1 right/bottom).
const SIZE = { // [cell w, cell h] in atlas pixels, 8 of them bleed on each side -> width of the drawing in units
  tall: [1024, 1536],   //  66
  square: [1024, 1024], // 100
  small: [682, 660],    // 103
  hero: [1365, 900],    // 153
  wide: [1024, 548],    // 189
  pano: [2048, 900],    // 230
  strip: [1365, 540],   // 257
  // Smaller cells, same shapes, for fillers that may be a little softer.
  panoM: [1358, 600], heroM: [907, 600], smallM: [620, 600], smallS: [472, 457], heroN: [1024, 675], wideS: [800, 428], stripS: [778, 308], stripN: [1024, 405],
};
const ART = {
  // --- tall, 66 wide. Loses top and bottom eighth on the squarer signs. ------------------------
  noir: { size: 'tall', tint: 'red', fx: ['slats', 33, 50, 'red', 'oxblood'], zoom: [.99, .92], draw(p) {
    p.bg();
    p.shade('M-4 104V88C6 81 15 79 21 75L33 90L45 75C52 79 61 81 70 88V104Z', 'slate', 'ink', 30);
    p.fill('M24 64H42V79L33 90L24 79Z', 'deepLo'); p.fill('M22 75L33 90L44 75L46 79L37 97H29L20 79Z', 'cream'); p.cut('M30.6 86H35.4L38.5 104H27.5Z', 'red');
    p.cut('M20 66L8 84L25 99L33 90Z', 'steel'); p.cut('M46 66L58 84L41 99L33 90Z', 'dusk');
    p.cut('M15 34C14 50 16 61 21 69C25 76 29 80.5 33 80.5C37 80.5 41 76 45 69C50 61 52 50 51 34Z', 'tan');
    p.fill('M33 34L31.6 46C31 50 38.4 56 38 58.6C37.6 61.4 33.4 61.2 32 61.4C32.8 64 34.6 65 34.6 66.6C34.6 69 32.4 70 33.2 72.4C34.8 75.4 34 78.4 33 80.5C37 80.5 41 76 45 69C50 61 52 50 51 34Z', 'darkLo');
    p.fill('M14.6 34H51.4L51 45C42 49 25 48.6 15 43.4Z', 'darkLo');
    p.fill('M18.6 48C21.4 45.4 26 45.4 29 48.4C26 50.6 21.6 50.6 18.6 48Z', 'white'); p.disc(24.6, 48, 1.9, 'ink'); p.line('M17.6 47.8C21 44.4 26.4 44.6 30 48.2', 'ink', 1.1);
    p.fill('M39 48.6C41.4 46.8 44.4 46.8 46.4 48.4C44 50 41 50 39 48.6Z', 'cab'); p.disc(42.4, 48.4, 1.1, 'ink');
    p.line('M20 55C22 60 21 65 24 70', 'tanLo', 1.5); p.line('M27.4 59.6C28.6 58 30.4 58.8 30.6 60.4', 'ink', .9);
    p.fill('M24.6 68C28 65.8 31.4 66.4 33 67.2V72C29.6 72 27 70.6 24.6 68Z', 'brick'); p.fill('M33 67.2C35 66.4 38.6 66 41 68C38.4 70.8 36 72 33 72Z', 'oxblood'); p.line('M24.6 68.2C29 68.8 37 69 41 68.2', 'ink', .8);
    p.shade('M13 29C13 14 18 6 27 5C31 4.6 32 8.4 36 7.8C44 5 51 9 53 29Z', 'cream', 'sand', 19, -1);
    p.fill('M13 29C13 25.6 13.3 22.6 14 20C26 24.6 41 24.6 51.8 19.4C52.6 22.6 53 25.6 53 29Z', 'ink');
    p.cut('M-3 36C6 25 18 26.4 33 27.4C48 28.4 60 23 70 29C65 40 48 43.4 33 42.4C18 41.4 5 43 -3 36Z', 'cream'); p.fill('M-3 36C8 38 20 37 33 37.8C48 38.8 61 36 70 29C65 40 48 43.4 33 42.4C18 41.4 5 43 -3 36Z', 'sand');
  } },
  singer: { size: 'tall', tint: 'copper', fx: ['rings', 54, 58, 'copper', 'bottle'], draw(p) {
    p.bg(); p.disc(14, 37, 25, 'hairA', true); p.disc(2, 54, 16, 'hairA'); p.disc(29, 24, 13, 'hairA');
    p.shade('M-8 106V86C4 80 8 84 16 88C26 92 36 82 42 84C50 87 56 96 58 106Z', 'red', 'oxblood', -14, 4);
    p.at(0, 20, .5, () => {
      head(p, { skin: 'deep', lo: 'deepLo', lip: 'red', lid: 'cab', l: 2, n: -3, o: 9, ear: false });
      p.cut('M60 6C44 14 46 34 40 44C36 52 38 62 31 68C24 84 12 86 -2 78C-26 50 -4 -16 40 -10C52 -8 60 -2 60 6Z', 'hairA');
      p.disc(33, 76, 8, 'cab', true); p.disc(33, 76, 3.6, 'goldLo');
    }, -.14);
    p.line('M57 72L62 110', 'ink', 3.2); p.at(55, 58, 1, () => {
      p.shade('M-8 -8Q-8 -15 0 -15Q8 -15 8 -8V9Q8 16 0 16Q-8 16 -8 9Z', 'cream', 'steel', 9);
      for (const x of [-4.6, -1.5, 1.6, 4.7]) p.line(`M${x} -11V-3M${x} 4V12`, 'ink', 1.1);
      p.bar(-8.6, -1.4, 17.2, 3.6, 'red');
    }, -.16);
    p.word('LIVE', 10, 89, 46, 14.5, 'cream', { ex: [1.3, 1.5, 'ink'] });
  } },
  sax: { size: 'tall', tint: 'red', fx: ['rings', 59, 78, 'red', 'brick'], draw(p) {
    p.bg(); p.word('JAZZ', 8, 34, 48, 14, 'cream', { ex: [1.5, 1.6, 'ink'] });
    p.shade('M-6 112C-8 84 0 68 14 64C26 62 34 68 36 78L42 112Z', 'denim', 'dusk', 17, 4);
    p.at(9, 38, .3, () => {
      head(p, { skin: 'dark', lo: 'darkLo', lip: 'brick', n: 2, l: 3, c: 2, lid: 'hairB' });
      p.fill('M58 8C40 0 8 6 6 40L16 66L26 60L27 46C34 44 38 30 40 18Z', 'hairA');
      p.shade('M4 12L9 -16C28 -23 48 -21 60 -14L66 12Z', 'cream', 'shell', -24); p.fill('M5.4 4L4 12L66 12L64.4 3C46 8 22 8 5.4 4Z', 'red');
      p.cut('M-16 18C6 6 62 4 96 14C92 22 60 18 -16 26Z', 'cream');
    }, .10);
    p.fill('M19 74L30 76L26 85L18 81Z', 'cream');
    p.line('M32 64.4L40 60C45.4 57.6 48.6 60.6 47.6 65', 'cab', 2.8); p.line('M31 64.8L35 62.8', 'ink', 3.4);
    p.limb([[47.6, 64, 1.9], [45.5, 77, 2.8], [43.4, 90, 3.9], [47, 100, 4.9], [55, 97.5, 5.7], [59, 87, 6.4], [59.5, 79, 8]], 'cab', 'goldLo', 2.6, .6);
    p.oval(60, 76, 9.6, 4.6, 'cab', -.12); p.oval(60, 76, 7.4, 3, 'umber', -.12);
    for (const [x, y, r] of [[45.6, 70, 1.2], [45, 75, 1.4], [43.8, 87, 1.7], [44.4, 92.6, 1.9], [57.6, 89, 2.1]]) p.disc(x, y, r, 'cream', true);
    p.limb([[10, 73, 7.4], [15, 89, 6.6], [35, 83, 4.6]], 'denim', 'navy', 1, 2.6); p.bar(35.4, 79, 2.6, 8.4, 'cream');
    p.limb([[38, 82.4, 3.4], [43, 80, 2.8], [48.4, 78.4, 1.6]], 'dark', 'darkLo', 0, 1.4); p.limb([[40, 85.4, 2.4], [48.4, 82.6, 1.5]], 'dark', 'darkLo', 0, 1);
  } },
  dancer: { size: 'tall', tint: 'cab', fx: ['rays', 29, 57, 'cab', 'ochre'], draw(p) {
    p.bg();
    p.limb([[25, 60, 3], [15, 64, 6], [6, 74, 7], [1, 90, 5]], 'red', 'oxblood', -2, 3); p.limb([[24, 60, 3], [18, 72, 6], [14, 84, 6], [12, 98, 3]], 'blush', 'red', -2, 2);
    p.limb([[36, 38, 3], [46, 50, 2.4], [58, 52, 1.8]], 'fairLo');
    p.limb([[28, 58, 6.8], [26.6, 73, 5.2], [26.4, 79, 3.6], [27, 89, 4.2], [25.6, 104, 2]], 'fair', 'fairLo', -3.4, 0);
    p.limb([[30, 57, 7], [41, 44, 5.8], [46.6, 37, 3.9], [53.4, 28, 4.1], [58.4, 18, 2.1], [60, 14, 1.7]], 'fair', 'fairLo', 2, 3.6);
    p.cut('M57.4 18.6C56.4 12 58 6 63.4 1C65 6 64.4 13 61.6 19.4Z', 'ink');
    p.shade('M20 36C17.6 45 22 50 20.6 58C22 65.4 34 66.4 37.4 58C34 50 37 44 37.4 36C32 41 25 41 20 36Z', 'ink', 'dusk', -9);
    p.limb([[21, 37, 3], [12, 31, 2.4], [6, 20, 1.8]], 'fair', 'fairLo', 1, 1.8); p.cut('M20.4 37C23 33 34 33 37 37C33 42 25 42 20.4 37Z', 'fair');
    p.at(5, 18, 1, () => { p.shade('M-5.6 0L-4.6 -11H4.6L5.6 0Z', 'navy', 'ink', 5); p.bar(-5.6, -3.4, 11.2, 2.4, 'red'); p.cut('M-10 0C-4 2 4 2 10 0C8 3.6 -8 3.6 -10 0Z', 'ink'); }, -.5);
    p.at(18.5, 13.5, .185, () => {
      head(p, { skin: 'fair', lo: 'fairLo', lid: 'copper', n: -6, bw: 3 });
      p.cut('M66 8C50 -14 0 -14 -6 30C-10 66 0 86 22 92C34 86 40 72 34 60C44 52 42 36 50 30C60 26 68 18 66 8Z', 'hairB'); p.cut('M-6 34C10 20 40 12 68 14L66 4C40 0 6 10 -8 24Z', 'red');
    }, .1);
    p.word('DANCE', 7, 80.5, 49, 12.5, 'cream', { ex: [1.4, 1.5, 'ink'], skew: .08 });
  } },

  // --- square, 100 wide. Loses top and bottom eighth on the wider signs. -----------------------
  boxer: { size: 'square', tint: 'cab', fx: ['rays', 50, 38, 'cab', 'cream'], zoom: [.92, .98], draw(p) {
    p.bg(); p.shade('M-8 110C-6 80 12 68 32 64H68C88 68 106 80 108 110Z', 'deep', 'deepLo', 34, 4); p.fill('M38 54H63L66 72C56 80 44 80 35 72Z', 'deepLo');
    p.cut('M33 32C33 15 41 7 50 7C59 7 67 15 67 32C67.6 46 62 60 50 65C38 60 32.4 46 33 32Z', 'deep');
    p.fill('M51 14C54 24 49 31 53.4 37.4C56.6 42 52 44 52 47.4C54 52 52 60 50 65C62 60 67.6 46 67 32C66.4 20 60 14 51 14Z', 'deepLo'); p.oval(32.4, 37, 2.8, 5.4, 'deep'); p.oval(67.6, 37, 2.8, 5.4, 'darkLo');
    p.cut('M32.4 32C30 12 40 4 50 4C60 4 70 12 67.6 32C65 24 62 18.4 50 18.4C38 18.4 35 24 32.4 32Z', 'hairA');
    p.line('M37 30.6L47.6 34M63.4 30.6L54.4 34', 'ink', 2.7); p.fill('M38.4 37C41.6 34.6 45 35.2 47.4 37.6C44.4 39.4 40.8 39.2 38.4 37ZM54.6 37.6C57 35.2 60 34.6 62.6 37C60 39.2 57.4 39.4 54.6 37.6Z', 'cream'); p.disc(44, 37, 1.6, 'ink'); p.disc(58, 37, 1.6, 'ink');
    p.line('M45 46.6C47 48.6 49 47.4 50 48.6C51.4 47.4 53.4 48.4 55 46.4', 'ink', 1.4); p.line('M37 44L41.4 45.6', 'red', 1.6);
    const glove = (x, y, s, r, f) => p.at(x, y, s, () => {
      p.shade('M-10 24H11L16 64H-16Z', 'deep', 'deepLo', 12); p.shade('M-11 17H11V31H-11Z', 'cream', 'shell', 12); p.line('M-3 19L3 23M3 19L-3 23M-3 24L3 28M3 24L-3 28', 'red', 1);
      p.shade('M-17 9C-23 -8 -15 -23 2 -23C17 -23 23 -12 21 2C20 12 15 19 6 20H-8C-14 19 -16 15 -17 9Z', 'red', 'oxblood', 20, 15); p.cut('M9 -9C18 -13 25 -4 21 7C17 15 9 12 6.4 6C5 1 5 -6 9 -9Z', 'red'); p.line('M-12 -6C-10 -14 -4 -18 3 -18', 'blush', 2.6);
    }, r, f);
    glove(27, 69, 1.06, .16, false); glove(74, 62, .98, -.2, true);
  } },
  gaze: { size: 'square', tint: 'copper', fx: ['dots', 50, 50, 'copper', 'bottle'], zoom: [.99, .92], draw(p) {
    p.bg(); p.cut('M-6 112C-4 70 -8 10 20 -8H80C106 8 104 70 106 112H84L80 60H20L16 112Z', 'hairA');
    p.fill('M36 84H68L74 112H30Z', 'deepLo'); p.cut('M14 -4C10 40 18 74 34 92C42 100 46 102 51 102C56 102 60 100 68 92C84 74 92 40 88 -4Z', 'deep');
    p.fill('M54 -4C52 20 48 34 52 46C54 56 63 66 58 71C55 74 51 73.4 48 73C50 77 53 79 53 82C53 90 50 92 52 95C53 98 52 100 51 102C56 102 60 100 68 92C84 74 92 40 88 -4Z', 'deepLo');
    const eye = (x, f, white) => p.at(x, 46, 1.06, () => {
      p.fill('M-16 -4C-9 -17 9 -17 18 -9C12 -3 -10 -3 -16 -4Z', 'copper'); p.fill('M-14 2.4C-8 -8 6 -9 15 -2C8 8.4 -6 9 -14 2.4Z', white); p.disc(.6, -.6, 6.2, 'bottle'); p.disc(.6, -.6, 3.2, 'ink'); p.disc(2.8, -3, 1.5, 'white');
      p.fill('M-15 4C-9 -9 6 -11 21 -7C9 -6.4 -5 -5 -15 4Z', 'ink'); p.line('M15 -5L22 -11M11 -7.4L16.6 -14M-10 5.4C-4 9 5 8.6 11 4', 'ink', 1.4); p.cut('M-17 -15C-9 -24 8 -25 20 -16C8 -20 -6 -19.6 -17 -15Z', 'hairA');
    }, 0, f);
    eye(30, true, 'white'); eye(72, false, 'shell');
    p.fill('M41 70C43 67 47 69 47.6 72C45.4 73.6 42 73 41 70Z', 'ink');
    p.fill('M35 86C41 81 46 78.6 50.6 80.6C55 78.6 60 81 67 86C61 95 56 96.6 51 96.6C45.4 96.6 41 95 35 86Z', 'red'); p.fill('M51 80.6C55 78.6 60 81 67 86C61 95 56 96.6 51 96.6Z', 'oxblood'); p.line('M35 86C43 87.6 58 87.6 67 86', 'ink', 1.2);
    p.cut('M-6 -8H106V20C92 27 74 21 56 25C38 29 22 22 -6 30Z', 'hairA'); p.line('M8 4C20 14 34 16 48 13M58 14C72 15 86 13 96 5', 'denim', 1.6);
    for (const x of [9, 93]) { p.disc(x, 76, 7, 'cab', true); p.sector(x, 76, 7, -.6, 2, 'goldLo'); }
  } },

  // --- small square, 103 wide ------------------------------------------------------------------
  masks: { size: 'smallM', tint: 'cab', fx: ['rays', 51, 50, 'navy', 'denim'], draw(p) {
    p.bg(); const M = 'M-23 -21C-10 -27 10 -27 23 -21C26 5 18 25 0 31C-18 25 -26 5 -23 -21Z', R = 'M0 -25.5C10 -25.6 18 -23.4 23 -21C26 5 18 25 0 31C3 20 -4 14 1 6C4 0 -4 -8 0 -25.5Z';
    p.limb([[58, 20, 2.4], [82, 6, 3], [98, 22, 3], [94, 44, 2.6], [104, 62, 2.4]], 'red', 'oxblood', 1, 1.4); p.limb([[30, 34, 2.4], [8, 30, 3], [6, 52, 3], [10, 74, 2.6], [2, 90, 2]], 'cab', 'goldLo', 1, 1.4);
    p.at(68, 40, 1.06, () => { p.cut(M, 'red'); p.fill(R, 'oxblood'); p.fill('M-17 -7C-12 -12 -6 -9 -4 -3C-9 -4 -14 -3 -17 -7ZM17 -7C12 -12 6 -9 4 -3C9 -4 14 -3 17 -7Z', 'ink'); p.line('M-18 -11C-13 -14 -8 -17 -4 -18M18 -11C13 -14 8 -17 4 -18', 'ink', 2); p.fill('M-12 20C-9 9 9 9 12 20C5 15 -5 15 -12 20Z', 'ink'); p.line('M-4 0C-6 5 -5 8 0 8', 'oxblood', 1.6); }, .24);
    p.at(35, 57, 1.12, () => { p.cut(M, 'cream'); p.fill(R, 'sand'); p.fill('M-18 -5C-15 -12 -6 -12 -4 -5C-8 -7 -14 -7 -18 -5ZM18 -5C15 -12 6 -12 4 -5C8 -7 14 -7 18 -5Z', 'ink'); p.line('M-19 -14C-15 -19 -8 -19 -4 -15M19 -14C15 -19 8 -19 4 -15', 'ink', 2); p.fill('M-15 8C-8 13 8 13 15 8C12 24 -12 24 -15 8Z', 'ink'); p.fill('M-8 18.4C-4 15.6 4 15.6 8 18.4C4 21 -4 21 -8 18.4Z', 'red'); p.disc(-14, 5, 3.6, 'blush'); }, -.22);
  } },
  cocktail: { size: 'smallS', tint: 'copper', fx: ['rings', 54, 34, 'bottle', 'copper'], draw(p) {
    p.bg(); p.disc(26, 66, 17, 'red'); p.at(52, 50, 1, () => {
      p.shade('M-20 36C-10 32 10 32 20 36C18 40 -18 40 -20 36Z', 'white', 'steel', 14); p.shade('M-2 4H2L3 36H-3Z', 'white', 'steel', 2.6);
      p.cut('M-40 -34H40L3 8H-3Z', 'white'); p.fill('M-31.6 -27H31.6L2.4 5H-2.4Z', 'cab'); p.fill('M10 -27H31.6L2.4 5H0Z', 'ochre'); p.oval(0, -27, 31.6, 3.4, 'lamp'); p.line('M-33 -30L-16 -11', 'white', 2.6); p.line('M-40 -34H40', 'white', 1.6);
      p.line('M-16 -6L28 -42', 'ink', 1.5); p.disc(28, -42, 2.6, 'red'); p.at(-1, -18, 1, () => { p.oval(0, 0, 8, 6.4, 'bottle'); p.oval(-1.4, -1.4, 5.4, 3.8, 'copper'); p.disc(6.4, 0, 2.4, 'red'); }, -.68);
      p.sector(32, -31, 13, -2.9, .25, 'cream'); p.sector(32, -31, 10.6, -2.8, .15, 'cab');
    }, .12);
  } },

  // --- hero wide, 153 wide ---------------------------------------------------------------------
  faces: { size: 'heroM', tint: 'red', zoom: [.99, .93], pan: [.4, 0], draw(p) {
    p.bg('red'); p.bar(76.5, -10, 100, 130, 'navy'); p.sector(76.5, 44, 36, PI / 2, PI * 1.5, 'cab'); p.sector(76.5, 44, 36, -PI / 2, PI / 2, 'cream');
    p.at(157, 1, .88, () => {
      head(p, { skin: 'dark', lo: 'darkLo', lip: 'brick', eye: 'shut', n: 2, l: 2, c: 3, b: 1, bw: 3.6 });
      p.cut('M62 8C52 -8 16 -10 2 14C-8 36 2 60 10 76L22 68C24 60 26 54 28 48L31 40C34 32 36 28 38 22C46 20 58 18 62 8Z', 'hairA');
      p.cut('M-30 150C-26 122 0 116 14 112C28 126 46 130 62 122C70 128 74 138 76 150Z', 'cream'); p.cut('M-34 150C-30 124 -6 116 10 110C18 126 34 138 44 150Z', 'slate');
    }, 0, true);
    p.at(-3, 1, .88, () => {
      p.cut('M56 4C30 -18 -22 -8 -28 34C-34 74 -20 104 -30 140H26C34 110 28 90 30 72Z', 'hairB');
      head(p, { skin: 'fair', lo: 'fairLo', lip: 'red', lid: 'copper', n: -4, l: 1, ear: false, brow: 'hairB' });
      p.cut('M62 8C44 -14 -14 -12 -22 30C-28 66 -12 92 14 98C30 92 36 78 31 64C38 60 38 48 42 40C48 30 60 22 62 8Z', 'hairB'); p.line('M50 6C24 6 4 26 2 54M38 20C22 32 16 52 20 76', 'rust', 2.2);
      p.disc(33, 74, 4.4, 'cab', true); p.line('M33 78V88', 'cab', 1.8); p.disc(33, 91, 3, 'cab');
      p.cut('M-34 150C-30 126 0 116 20 116C36 122 48 126 62 124C72 130 78 140 80 150Z', 'ink');
    });
  } },
  runner: { size: 'heroM', tint: 'copper', fx: ['stripes', 76, 50, 'copper', 'glassy'], pan: [-.8, 0], draw(p) {
    p.bg(); p.fill('M-10 104V88L170 76V104Z', 'rust'); p.fill('M-10 95L170 85V88L-10 99Z', 'cream'); p.line('M22 26H52M12 38H44M26 50H46', 'cream', 2.4);
    p.limb([[91, 34, 5.6], [103, 45, 4.4], [115, 35, 3.6], [119, 29, 3]], 'darkLo');
    p.limb([[69, 60, 9.4], [55, 71, 7.4], [46, 78, 5.2], [34, 72, 5], [22, 66, 2.8]], 'dark', 'darkLo', 1, 4.4);
    p.at(21, 65, 1, () => { p.shade('M-5 5C-8 -2 -6 -7 -1 -8C6 -7 9 -1 8 4L-1 9Z', 'cream', 'shell', 6, 7); p.fill('M-6 6L-9 -7L-5 -8L-1 9Z', 'red'); }, .3);
    p.limb([[73, 60, 9.4], [89, 64, 8], [100, 66, 5.8], [100, 78, 5.4], [96, 91, 3]], 'dark', 'darkLo', -1.4, 4); p.shade('M90 88L99 88C103 91 111 93 115 97C114 100 110 100 106 100H90C88 96 89 91 90 88Z', 'cream', 'shell', 0, 6); p.bar(89, 98, 25, 2.4, 'red');
    p.limb([[70, 57, 10.4], [84, 62, 10], [90, 63.4, 9]], 'navy', 'dusk', -2, 5); p.limb([[70, 58, 10], [62, 66, 9]], 'navy', 'dusk', 1, 5);
    p.limb([[89, 32, 8.4], [81, 45, 9.6], [72, 56, 9]], 'cab', 'ochre', -4, 3); p.at(82, 44, 1, () => { p.cut('M-7 -5H7V5H-7Z', 'cream'); p.word('42', -4.6, 3, 9.2, 6, 'ink'); }, .55);
    p.at(86, -1, .27, () => {
      head(p, { skin: 'dark', lo: 'darkLo', lip: 'brick', eye: 'open', n: 1, l: 3, c: 2, o: 3, bw: 3.6 });
      p.cut('M62 8C50 -8 14 -10 2 14C-8 36 2 60 10 74L20 68C24 60 26 54 28 48L38 22C46 20 58 18 62 8Z', 'hairA'); p.cut('M-4 24C16 14 44 12 73 27L72 18C48 4 12 4 -2 14Z', 'red');
    }, .16);
    p.limb([[85, 33, 6.2], [72, 28, 5.4], [59, 36, 4.4], [60, 49, 3.6], [64, 54, 3.4]], 'dark', 'darkLo', 1, 3.4);
  } },

  // --- wide, 189 wide. Loses up to a tenth at either end. --------------------------------------
  curtain: { size: 'wideS', tint: 'red', draw(p) {
    p.bg('dusk'); p.fill('M46 -10L10 110H92L60 -10ZM143 -10L179 110H97L129 -10Z', 'navy'); p.fill('M94.5 -10L46 86H143Z', 'denim'); p.bar(-10, 90, 220, 20, 'goldLo'); p.oval(94.5, 89, 56, 7, 'cream');
    p.word('TONIGHT', 46, 48, 97, 20, 'cream', { ex: [1.4, 1.6, 'ink'] }); p.word('8 PM', 60, 82, 69, 25, 'cab', { ex: [1.8, 2, 'ink'] });
    const drape = () => {
      p.shade('M-10 -10H58C54 20 38 34 27 52C32 66 36 84 38 110H-10Z', 'red', 'brick', -26);
      for (const [a, b, c, d] of [[2, 6, 9, 5], [16, 13, 15, 14], [30, 19, 22, 23], [44, 24, 28, 32]]) p.line(`M${a} -10C${a} 20 ${b} 36 ${b} 52C${c} 72 ${d} 90 ${d} 110`, 'oxblood', 3);
      p.cut('M-10 50C6 54 18 54 30 47L32 55C20 61 6 61 -10 57Z', 'cab'); p.disc(29, 52, 3.6, 'goldLo'); p.cut('M26 55H32L34 68H24Z', 'cab');
    };
    drape(); p.at(189, 0, 1, drape, 0, true);
    for (let i = 0; i < 7; i++) { const a = i * 27 - 3; p.shade(`M${a} -10H${a + 33}C${a + 33} 16 ${a} 16 ${a} -10Z`, 'red', 'oxblood', 0, -8); p.line(`M${a + 1.6} -3C${a + 5} 12 ${a + 28} 12 ${a + 31.4} -3`, 'cab', 1.6); }
  } },
  piano: { size: 'wide', tint: 'red', fx: ['slats', 95, 20, 'red', 'oxblood'], pan: [.8, 0], draw(p) {
    p.bg(); p.at(95, 56, 1, () => {
      p.shade('M-130 -26H130V-8H-130Z', 'dusk', 'ink', 0, 9); p.bar(-130, -9, 260, 3, 'cab'); p.bar(-130, -6, 260, 72, 'white'); p.bar(-130, -6, 260, 5, 'shell');
      for (let i = -9; i <= 9; i++) p.bar(i * 13 - .5, -6, 1, 72, 'ink');
      for (let i = -9; i <= 9; i++) { const k = (i + 14) % 7; if (k !== 2 && k !== 6) p.shade(`M${i * 13 - 4} -7H${i * 13 + 4}V25H${i * 13 - 4}Z`, 'slate', 'ink', 2, -3); }
      const hand = () => {
        p.limb([[84, 74, 20], [64, 50, 14.6], [54, 38, 12]], 'navy', 'dusk', 3, 5); p.limb([[54, 38, 11.4], [49, 32, 10.6]], 'white', 'shell', 2, 5); p.disc(56, 41, 1.7, 'cab');
        for (const f of [[[38, 24, 4.6], [40, 12, 4], [36, 18, 3]], [[33, 22, 4.8], [31, 7, 4.2], [24, 14, 3]], [[28, 22, 4.8], [20, 7, 4.2], [12, 15, 3]], [[26, 26, 4.6], [11, 12, 4], [3, 20, 3]]]) p.limb(f, 'deep', 'deepLo', 1, 3);
        p.limb([[46, 32, 10], [36, 25, 9.4], [30, 25, 7]], 'deep', 'deepLo', 1, 6); p.limb([[36, 32, 5], [20, 33, 4.2], [11, 31, 3.2]], 'deep', 'deepLo', 0, 3.4);
      };
      hand(); p.at(-6, 0, 1, hand, 0, true);
    }, -.13);
  } },
  crossing: { size: 'wideS', tint: 'cab', fx: ['rays', 95, 64, 'cab', 'ochre'], draw(p) {
    p.bg(); p.bar(-10, 62, 220, 50, 'slate'); for (let i = 0; i < 9; i++) { const x = i * 25 - 12, k = (i - 4) * 1.4; p.fill(`M${x} 63H${x + 13}L${x + 13 + k} 69H${x + k}Z`, 'cream'); }
    p.shade('M22 -10H46L38 32L20 60L9 53L22 27Z', 'navy', 'dusk', 9); p.cut('M20 59L9 52L1 64C2 67 6 68 9 67L14 62Z', 'ink');
    p.shade('M24 -10H52L58 29L74 58L62 63L43 35Z', 'denim', 'navy', 11); p.cut('M62 61L74 56C80 60 87 60 89 66H62Z', 'ink');
    p.limb([[108, 14, 7], [105, 31, 5], [98, 42, 4.6], [92, 56, 2.2]], 'deepLo'); p.cut('M88 55L95 57L97 66H94L90 61C86 66 82 67 79 66C80 61 85 59 88 55Z', 'red');
    p.limb([[124, 14, 7], [129, 30, 5.2], [131, 42, 4.6], [138, 56, 2.2]], 'deep', 'deepLo', -4, 1); p.cut('M134.6 54L141.6 54C144 60 151 61 153 66H146L139 60L137.4 66H134.6Z', 'red');
    p.shade('M100 -10H132L140 20H92Z', 'red', 'oxblood', 17, 2); p.line('M112 -10L106 20M121 -10L124 20', 'oxblood', 1.6);
    p.shade('M160 -10H200V64H184L180 34L171 64H158L164 24Z', 'cream', 'sand', 12); p.cut('M158 62H172L171 67H150C150 63 155 63 158 62Z', 'umber'); p.cut('M184 62H200V67H176C176 64 181 64 184 62Z', 'umber');
    p.word('42ND ST', 25, 93, 138, 20, 'cream', { ex: [1.8, 2, 'ink'], track: .07 });
  } },
  shades: { size: 'wide', tint: 'red', zoom: [.99, .92], draw(p) {
    p.bg('tan'); p.fill('M99 -10C96 20 92 40 97 54C100 66 110 78 104 84C101 87 97 86.6 94 86C96 92 96 98 94 112H210V-10Z', 'tanLo'); p.fill('M80 82C83 79 88 81 88.6 85C86 87 81.6 86 80 82Z', 'ink');
    p.cut('M-10 -10H210V6C150 24 118 6 95 15C70 5 40 24 -10 8Z', 'cab'); for (let i = 0; i < 11; i++) p.disc(8 + i * 17.6, i % 2 ? 1 : 6, 3.1, 'red');
    p.line('M34 25C46 17 62 17 78 24M112 24C128 17 144 17 156 25', 'hairA', 4);
    const L = 'M24 32C44 27 72 28 86 36C89 58 78 77 55 77C32 77 22 58 24 32Z', RL = 'M166 32C146 27 118 28 104 36C101 58 112 77 135 77C158 77 168 58 166 32Z';
    p.cut('M12 28C40 20 74 22 95 34C116 22 150 20 178 28L172 40C170 66 156 83 134 83C114 83 104 66 100 48C97 44 93 44 90 48C86 66 76 83 56 83C34 83 20 66 18 40Z', 'red');
    for (const [shape, dx] of [[L, 0], [RL, 80]]) p.clip(shape, () => p.at(dx, 0, 1, () => {
      p.bar(0, 0, 100, 100, 'cream'); p.disc(66, 46, 12, 'cab'); p.fill('M10 80V56H28V48H35V60H42V40H45V33H47V40H50V62H56V52H63V46H69V58H76V50H92V80Z', 'navy'); p.fill('M10 80V68H32V62H40V70H52V64H60V72H72V62H92V80Z', 'ink');
      for (const [x, y] of [[30, 54], [44, 46], [44, 54], [65, 53], [36, 66], [56, 68], [78, 66]]) p.bar(x, y, 2, 3.4, 'cab');
      p.line('M33 37L31 50', 'white', 3);
    }));
  } },

  // --- panorama, 230 wide. Loses a sixth top and bottom on the longest screen. -----------------
  scarf: { size: 'panoM', tint: 'cab', fx: ['rays', 156, 46, 'cab', 'ochre'], zoom: [.99, .92], pan: [.6, 0], draw(p) {
    p.bg();
    p.limb([[134, 78, 13], [106, 62, 18], [74, 74, 20], [40, 56, 19], [6, 62, 17], [-22, 48, 14]], 'red', 'oxblood', 2, 12); p.limb([[130, 74, 4], [104, 54, 4.4], [74, 64, 5], [40, 45, 4.6], [4, 52, 4], [-20, 38, 3]], 'blush');
    p.limb([[134, 88, 11], [108, 88, 13], [80, 98, 13], [44, 82, 12], [10, 92, 11], [-20, 82, 8]], 'copper', 'bottle', 2, 8); p.limb([[126, 84, 1.6], [104, 82, 2], [80, 91, 2], [44, 76, 2], [8, 85, 1.6]], 'cream');
    p.at(122, 4, .86, () => {
      p.cut('M-30 150C-20 120 20 112 34 112C50 120 60 122 66 120C84 126 96 136 100 150Z', 'navy');
      head(p, { skin: 'fair', lo: 'fairLo', lip: 'red', eye: null, brow: null, n: -3, l: 1.5, ear: false });
      p.cut('M62 4C70 12 74 20 74 26C64 24 54 30 49 42C46 50 45 58 40 64C34 40 40 14 62 4Z', 'hairB');
      p.shade('M66 6C48 -16 -4 -14 -14 24C-22 58 -8 86 8 98C26 110 48 112 66 104C54 98 44 84 41 64C38 42 48 22 66 6Z', 'red', 'oxblood', -36, 8); p.line('M50 2C26 8 14 34 18 66M28 -4C6 10 -2 42 6 76', 'blush', 3); for (const [x, y] of [[34, 22], [10, 28], [28, 50], [2, 56], [22, 80], [40, 92]]) p.disc(x, y, 3.4, 'cream');
      p.cut('M37 41L50 36C60 32 74 33 81 36C82 48 76 57 66 57C56 57 50 51 49 43L38 46Z', 'ink'); p.fill('M54 40C62 36.6 72 37 77.4 39C77.4 47 73 53 66 53C59 53 54.6 47.6 54 40Z', 'bottle'); p.fill('M61 38.4H68L62 52C59 51 57.4 49.4 56.4 47.4Z', 'glassy');
    }, -.05);
  } },
  chorus: { size: 'panoM', tint: 'red', fx: ['rays', 115, 112, 'navy', 'denim'], pan: [-.8, 0], zoom: [.96, .96], draw(p) {
    p.bg(); p.bar(-10, 87, 260, 30, 'rust'); p.bar(-10, 86, 260, 2, 'cab');
    const T = [['fair', 'fairLo'], ['deep', 'deepLo'], ['tan', 'tanLo'], ['dark', 'darkLo'], ['fair', 'fairLo'], ['tan', 'tanLo'], ['deep', 'deepLo']];
    for (let i = 0; i < 7; i++) p.at(i * 37 - 8, 0, 1, () => {
      const [a, b] = T[i], c = i % 2 ? 'cream' : 'red', lo = i % 2 ? 'shell' : 'oxblood';
      p.limb([[-3, 24, 9.4], [-3, 44, 7.2], [-2.6, 53, 5.2], [-1.6, 65, 5.8], [-3, 81, 2.8], [-3, 85, 2.6]], a, b, -5, 0); p.cut('M-6.4 81H.4C1 87 8 89 10 93H4L-2 89L-4 93.6H-6.4Z', 'ink');
      p.limb([[3, 25, 9.4], [15, 27, 8.4], [24.6, 31, 6], [26.6, 42, 5.6], [24, 57, 3], [23, 61, 2.6]], a, b, -3, 5); p.cut('M19.8 59L26.4 60C28 66 27 73 22 80C20 78 21 72 19 68L16 72L14.6 71Z', 'ink');
      p.shade('M-15 -10H15C19 4 20 14 18 22C15 30 11 24 7 29C3 34 -1 25 -5 30C-9 34 -12 26 -16 27C-20 20 -18 4 -15 -10Z', c, lo, -15, 8); p.line('M-7 6C-10 12 -9 18 -11 23M2 6C1 12 2 18 1 25M9 6C12 10 11 16 12 22', lo, 1.4); p.bar(-14.6, 2, 30, 3.4, 'cab');
    });
    for (let i = 0; i < 17; i++) { p.sector(i * 14.6, 98, 5.4, PI, TAU, 'cab'); p.sector(i * 14.6, 98, 3.2, PI, TAU, 'cream'); }
  } },

  // --- word strips, 257 wide. Keep words between 26 and 231, 14 and 86. -------------------------
  broadway: { size: 'stripS', tint: 'red', fx: ['rays', 128.5, 88, 'red', 'oxblood'], draw(p) {
    p.bg(); p.word('ON', 108, 33, 41, 18, 'cab', { ex: [1.2, 1.4, 'ink'] }); for (const s of [-1, 1]) for (let i = 0; i < 6; i++) p.disc(128.5 + s * (32 + i * 12), 24, i % 2 ? 2.2 : 3.6, i % 2 ? 'cream' : 'cab', true);
    p.word('BROADWAY', 31, 83, 193, 42, 'cream', { ex: [3, 3.6, 'ink'], track: .04 });
  } },
  newyork: { size: 'strip', tint: 'cab', fx: ['rays', 128, 62, 'cab', 'rust'], pan: [.6, 0], draw(p) {
    p.bg(); p.disc(128, 50, 38, 'red');
    p.fill('M-10 115V62H12V50H28V58H44V40H50V34H58V40H64V62H86V52H102V46H118V56H136V42H142V30H146V20H148V30H152V42H158V60H182V48H206V38H222V54H240V44H275V115Z', 'oxblood');
    p.cut('M-10 115V78H18V70H36V82H56V62H62V52H68V44H71V36H73V44H76V52H82V62H88V80H112V70H132V84H150V64H162V52H168V30H172V20H176V11H177.6V2H178.8V11H180V20H184V30H188V52H194V64H208V78H230V68H252V80H275V115Z', 'ink');
    for (const x of [171, 175, 179, 183]) p.bar(x, 33, 1.4, 44, 'cab'); for (const x of [65, 70, 75]) p.bar(x, 55, 2, 17, 'cream');
    p.word('NEW YORK', 32, 82, 192, 29, 'cream', { ex: [2.4, 2.8, 'red'], track: .06 });
  } },

  // --- the painted adverts. Tints are the colour each one throws on the street. ----------------
  bakkerPano: { size: 'pano', pic: 'bakker-pano', tint: 0xff9a3e, spare: 'scarf' }, bakkerTall: { size: 'tall', pic: 'bakker-tall', tint: 0xff8a3a, spare: 'noir', keep: [.5, .85] },
  allowedPano: { size: 'pano', pic: 'allowed-pano', tint: 0xe8cf9e, spare: 'chorus' }, allowedTall: { size: 'tall', pic: 'allowed-tall', tint: 0x856bff, spare: 'dancer' },
  stayWide: { size: 'wide', pic: 'stay-wide', tint: 0x47bdff, spare: 'crossing', keep: [.15, .5] }, staySquare: { size: 'square', pic: 'stay-square', tint: 0x47bdff, spare: 'gaze' }, stayTall: { size: 'tall', pic: 'stay-tall', tint: 0x2f9fe0, spare: 'sax' },
  flipperHero: { size: 'hero', pic: 'flipper-hero', tint: 0x4f9c9c, spare: 'faces' }, flipperTall: { size: 'tall', pic: 'flipper-tall', tint: 0x3f9a90, spare: 'singer' }, flipperSmall: { size: 'small', pic: 'flipper-small', tint: 0x1f8c88, spare: 'masks' },
  mosterdStrip: { size: 'strip', pic: 'mosterd-strip', tint: 0xf0ad17, spare: 'broadway' }, mosterdSquare: { size: 'square', pic: 'mosterd-square', tint: 0xff9e47, spare: 'boxer', keep: [.5, .75] }, mosterdSmall: { size: 'small', pic: 'mosterd-small', tint: 0xf0ad17, spare: 'cocktail' },
  stroopWide: { size: 'wide', pic: 'stroop-wide', tint: 0xff9e47, spare: 'curtain' }, stroopHero: { size: 'hero', pic: 'stroop-hero', tint: 0xe8703a, spare: 'runner' },
  dingPano: { size: 'pano', pic: 'ding-pano', tint: 0xffb84a, spare: 'scarf' }, dingTall: { size: 'tall', pic: 'ding-tall', tint: 0xffb84a, spare: 'noir', keep: [.5, .9] },
  martWide: { size: 'wide', pic: 'mart-wide', tint: 0xe59a3c, spare: 'piano' }, martSmall: { size: 'small', pic: 'mart-small', tint: 0x4a72d8, spare: 'cocktail' },
  beauTall: { size: 'tall', pic: 'beau-tall', tint: 0xff6a6a, spare: 'singer' }, beauHero: { size: 'hero', pic: 'beau-hero', tint: 0xff6a6a, spare: 'faces' },
  putSquare: { size: 'square', pic: 'put-square', tint: 0x3fd09a, spare: 'gaze', keep: [.5, .1] }, putStrip: { size: 'strip', pic: 'put-strip', tint: 0xf0a52a, spare: 'broadway' },
  slavinkTall: { size: 'tall', pic: 'slavink-tall', tint: 0xe0604a, spare: 'dancer', keep: [.5, .45] },
  stekoSquare: { size: 'square', pic: 'steko-square', tint: 0x9fc0f0, spare: 'boxer', keep: [.5, .4] }, stekoHero: { size: 'heroN', pic: 'steko-hero', tint: 0x9fc0f0, spare: 'runner' },
  // The second look of every brand.
  bakkerHero: { size: 'heroN', pic: 'bakker-hero', tint: 0xe08a50, spare: 'faces', keep: [.3, .4] }, allowedSquare: { size: 'square', pic: 'allowed-square', tint: 0xe8cf9e, spare: 'gaze', keep: [.6, .5] },
  flipperWide: { size: 'wide', pic: 'flipper-wide', tint: 0x4f9c9c, spare: 'crossing', keep: [.55, .1] }, mosterdTall: { size: 'tall', pic: 'mosterd-tall', tint: 0xf0ad17, spare: 'sax', keep: [.5, .9] },
  stroopTall: { size: 'tall', pic: 'stroop-tall', tint: 0xe8703a, spare: 'noir', keep: [.5, .85] }, dingHero: { size: 'heroN', pic: 'ding-hero', tint: 0xffb84a, spare: 'runner', keep: [.3, .4] },
  martTall: { size: 'tall', pic: 'mart-tall', tint: 0x6a72d0, spare: 'dancer', keep: [.5, .35] }, beauSquare: { size: 'square', pic: 'beau-square', tint: 0xff6a6a, spare: 'boxer', keep: [.5, .8] },
  putTall: { size: 'tall', pic: 'put-tall', tint: 0x3fd09a, spare: 'singer', keep: [.5, .25] }, slavinkHero: { size: 'heroN', pic: 'slavink-hero', tint: 0xe0604a, spare: 'faces' },
  stekoTall: { size: 'tall', pic: 'steko-tall', tint: 0x9fc0f0, spare: 'noir', keep: [.5, .4] },
  // Stay Connected calls abroad, and the other taxi company.
  stayDust: { size: 'wide', pic: 'stay-dust', tint: 0x3f8fe0, spare: 'piano', keep: [.3, .3] }, stayHello: { size: 'square', pic: 'stay-hello', tint: 0xff8a50, spare: 'gaze' },
  stayTwee: { size: 'tall', pic: 'stay-twee', tint: 0x47a5ff, spare: 'sax', keep: [.5, .6] }, stayLine: { size: 'heroN', pic: 'stay-line', tint: 0xd8603a, spare: 'runner', keep: [0, 1] },
  laxiWide: { size: 'wide', pic: 'laxi-wide', tint: 0xff7a3a, spare: 'shades', keep: [.5, .7] }, laxiTall: { size: 'tall', pic: 'laxi-tall', tint: 0x5a66c0, spare: 'dancer', keep: [.5, 1] },
  laxiSquare: { size: 'square', pic: 'laxi-square', tint: 0x2fa0b0, spare: 'boxer', keep: [1, .2] }, laxiStrip: { size: 'stripN', pic: 'laxi-strip', tint: 0xf0ad40, spare: 'broadway', keep: [.3, .95] },
};

// The atlas pages, square, as many units a side as SHEETS says; the shader has one texture for each. Cells keep an 8 unit
// bleed that the artwork paints over. An array inside a row is a stack.
const SHEETS = [4096, 4096, 4096, 2048], BLEED = 8;
const PAGES = [
  [['bakkerTall', 'allowedTall', 'flipperTall', 'stayTall'], ['dingTall', 'beauTall', 'slavinkTall', ['stekoHero', 'crossing', 'curtain']], ['staySquare', 'mosterdSquare', 'stekoSquare', 'putSquare']], // 1536 + 1536 + 1024
  [['bakkerPano', 'allowedPano'], ['flipperHero', 'stroopHero', 'flipperSmall', 'mosterdSmall'], ['dingPano', 'beauHero', 'martSmall'], // 900 + 900 + 900
    ['mosterdStrip', 'newyork', 'putStrip'], ['stayWide', 'stroopWide', 'martWide', 'shades'], ['broadway']], // + 540 + 548 + 308
  [['mosterdTall', 'stroopTall', 'martTall', 'putTall'], ['stekoTall', 'stayTwee', 'laxiTall', ['bakkerHero', 'dingHero']], ['allowedSquare', 'beauSquare', 'stayHello', 'laxiSquare']], // 1536 + 1536 + 1024
  [['slavinkHero', 'stayLine'], ['flipperWide', 'stayDust'], ['laxiWide', 'laxiStrip']], // 675 + 548 + 548 of 2048
];
const FX = ['', 'rays', 'rings', 'stripes', 'slats', 'dots'], INKS = [];
const inkId = (c) => { const i = INKS.indexOf(c); return i < 0 ? INKS.push(c) - 1 : i; }; // the shader has room for 16 pattern colours

function drawAtlas(low) {
  return PAGES.map((rows, page) => {
    const S = SHEETS[page], size = low ? S / 2 : S, cv = document.createElement('canvas'); cv.width = cv.height = size;
    const g = cv.getContext('2d'); g.scale(size / S, size / S); g.imageSmoothingQuality = 'high'; g.fillStyle = css('ink'); g.fillRect(0, 0, S, S);
    const paper = new Paper(g); let y = 0;
    for (const row of rows) {
      let x = 0, tall = 0;
      for (const cell of row) {
        const pile = [].concat(cell); let top = y, wide = 0;
        for (const name of pile) {
          const a = ART[name], [w, h] = SIZE[a.size], iw = w - BLEED * 2, ih = h - BLEED * 2, img = a.pic && take(a.pic);
          const src = a.pic && !img ? ART[a.spare] : a; // a picture that never came: its spare is drawn in its place
          g.save(); g.beginPath(); g.rect(x, top, w, h); g.clip(); g.translate(x + BLEED, top + BLEED);
          if (img) { // stretched over the bleed first, then in true proportion over the sheet itself
            const k = Math.max(iw / img.naturalWidth, ih / img.naturalHeight), dw = img.naturalWidth * k, dh = img.naturalHeight * k;
            g.drawImage(img, -BLEED, -BLEED, w, h); g.drawImage(img, (iw - dw) / 2, (ih - dh) / 2, dw, dh);
          } else { g.scale(ih / 100, ih / 100); src.draw(paper); }
          g.restore();
          a.x = x + BLEED; a.y = top + BLEED; a.w = iw; a.h = ih; a.page = page; a.sheet = S; a.rgb = new THREE.Color(TONE[src.tint] ?? src.tint);
          const [kind, fx, fy, c0, c1] = src.fx || ['', 50, 50, 'red', 'red'];
          a.kind = FX.indexOf(kind); a.cx = (a.x + fx * ih / 100) / S; a.cy = 1 - (a.y + fy * ih / 100) / S; a.duo = inkId(c0) * 16 + inkId(c1); a.k = S / ih;
          top += h; wide = Math.max(wide, w);
        }
        x += wide; tall = Math.max(tall, top - y);
      }
      y += tall;
    }
    // Premultiplied, so that the holes for the moving patterns filter cleanly at their edges.
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.premultiplyAlpha = true; t.anisotropy = low ? 4 : 8;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    return t;
  });
}

// ---------------------------------------------------------------------------------------------
// WHAT HANGS WHERE. Every screen shows its list in steps of 12 s, all on the same count, so the columns below can be
// read downwards to keep one brand from being up twice side by side. Lists are 2 or 4 long, and 12 x 4 divides the
// 172800 s world clock. off = seconds this screen runs ahead: under 2 s of difference inside a view.
// wipe = [type, dx, dy]: 0 straight, 1 blinds, 2 iris, 3 steps. bulbs = a border of lamps over the edge of the picture: drawn sheets only.
const HOLD = 12;
const SHOW = {
  // South: 42nd to 44th Street.
  'ts3:0': { list: ['bakkerTall', 'laxiTall', 'allowedTall', 'stayTwee'], off: 0, wipe: [0, 0, -1], band: 'cream' },
  drum: { list: ['stayTall', 'flipperTall', 'laxiTall', 'stekoTall'], off: .9, wipe: [0, 1, 0], band: 'cream' },
  'ts4:0': { list: ['allowedPano', 'bakkerPano', 'dingPano', 'laxiStrip'], off: 1.5, wipe: [1, 1, 0], band: 'red' },
  'ts3:1': { list: ['martWide', 'stayDust', 'stroopWide', 'flipperWide'], off: .5, wipe: [3, 1, 0], band: 'cab' },
  'onets:0': { list: ['martSmall', 'putSquare', 'stekoSquare', 'mosterdSmall'], off: 0, wipe: [0, 0, 1], band: 'cream' },
  'onets:1': { list: ['slavinkTall', 'dingTall', 'putTall', 'beauTall'], off: .5, wipe: [0, 1, 0], band: 'cab' },
  'onets:2': { list: ['beauTall', 'stroopTall', 'slavinkTall', 'martTall'], off: 1, wipe: [1, 0, 1], band: 'cream' },
  'onets:3': { list: ['flipperTall', 'stekoTall', 'bakkerTall', 'putTall'], off: 1.5, wipe: [0, -.6, .8], band: 'red' },
  'onets:5': { list: ['dingTall', 'laxiTall', 'stayTall', 'flipperTall'], off: .7, wipe: [3, 0, 1], band: 'cream' },
  'onets:6': { list: ['allowedTall', 'martTall', 'flipperTall', 'laxiTall'], off: 1.2, wipe: [0, 0, 1], band: 'cab' },
  'b1500:0': { list: ['laxiSquare', 'stekoSquare', 'putSquare', 'allowedSquare'], off: 1.8, wipe: [3, 0, 1], band: 'cab' },
  'b1500:2': { list: ['dingHero', 'stayLine', 'slavinkHero', 'bakkerHero'], off: .3, wipe: [2, 0, 1], band: 'cream' },
  // Middle: 44th to 46th Street.
  'marriott:0': { list: ['bakkerPano', 'laxiStrip', 'allowedPano', 'dingPano'], off: 4, wipe: [0, 1, 0], band: 'cab' },
  'astor:0': { list: ['newyork', 'broadway'], off: 4.6, wipe: [3, -1, 0], band: 'cream' },
  'astor:2': { list: ['shades', 'martWide', 'stroopWide', 'laxiWide'], off: 5.2, wipe: [0, 1, 0], band: 'red' },
  'bowtie:0': { list: ['mosterdSquare', 'putSquare', 'laxiSquare', 'beauSquare'], off: 5.6, wipe: [0, .8, .6], band: 'ink' },
  'b1540:0': { list: ['dingTall', 'stroopTall', 'bakkerTall', 'martTall'], off: 4.3, wipe: [0, 0, 1], band: 'ink' },
  'b1540:1': { list: ['flipperWide', 'dingHero', 'stayDust', 'crossing'], off: 4.9, wipe: [1, 1, 0], band: 'cream' },
  // North: 46th to 48th Street.
  'w46b:0': { list: ['slavinkTall', 'beauTall', 'stroopTall', 'flipperTall'], off: 5.4, wipe: [0, .6, .8], band: 'red' },
  'palace:0': { list: ['stekoSquare', 'allowedSquare', 'mosterdSquare', 'staySquare'], off: 6, wipe: [2, 0, 1], band: 'cream' },
  'ms1585:3': { list: ['putSquare', 'mosterdSquare', 'beauSquare', 'laxiSquare'], off: 6.4, wipe: [1, 0, 1], band: 'cream' },
  'ts2:0': { list: ['dingTall', 'putTall', 'allowedSquare', 'stekoSquare'], off: 5.8, wipe: [1, 0, 1], band: 'cream' },
  'ts2:1': { list: ['beauSquare', 'staySquare', 'laxiSquare', 'putSquare'], off: 6.3, wipe: [0, 0, -1], band: 'red' },
  'ts2:3': { list: ['flipperSmall', 'stekoSquare', 'mosterdSmall', 'allowedSquare'], off: 6.8, wipe: [0, 1, 0], band: 'cream' },
  'e47:1': { list: ['stayLine', 'bakkerHero', 'curtain', 'slavinkHero'], off: 5.6, wipe: [0, -1, 0], band: 'red' },
  'e47:3': { list: ['crossing', 'martWide', 'stayDust', 'dingHero'], off: 6.6, wipe: [0, 1, 0], band: 'cab' },
};
const BOARD = {
  'ts3:2': 'beauHero', 'ts4:1': 'mosterdStrip', 'onets:4': 'mosterdTall', 'onets:11': 'mosterdSquare', 'onets:12': 'stekoSquare', 'onets:13': 'bakkerTall', 'onets:14': 'beauTall',
  'paramount:0': 'laxiWide', 'paramount:1': 'putStrip', 'b1500:1': 'stroopWide', 'b1500:3': 'flipperWide', 'astor:1': 'stayWide', 'bowtie:1': 'flipperHero',
  'marriott:1': 'stekoSquare', 'marriott:2': 'martSmall', 'b1540:2': 'curtain', 'b1540:3': 'stekoHero', 'w46a:0': 'stayHello', 'w46c:0': 'allowedSquare', 'palace:1': 'laxiStrip', 'e47:0': 'flipperSmall', 'e47:2': 'stroopHero', 'ts2:2': 'martSmall',
};
// Painted cabinets; everything not named stays soot. Neon needs a dark frame, bulbs want a bold one.
const FRAMES = {
  'marriott:0': 'red', 'marriott:2': 'bottle', 'astor:0': 'bottle', 'astor:2': 'cream', 'ts4:0': 'cream', 'ts4:1': 'bottle', 'palace:0': 'red', 'palace:1': 'bottle', 'bowtie:0': 'cream', 'bowtie:1': 'cream',
  'b1500:0': 'oxblood', 'b1500:1': 'oxblood', 'b1500:2': 'bottle', 'ts3:1': 'red', 'ts3:2': 'cream', 'paramount:0': 'red', 'paramount:1': 'bottle', 'w46b:0': 'cream', 'w46c:0': 'red', 'b1540:0': 'bottle', 'b1540:1': 'cream', 'b1540:3': 'red',
  'e47:1': 'bottle', 'e47:2': 'red', 'onets:5': 'cream', 'onets:6': 'cream', 'onets:11': 'red', 'onets:12': 'bottle', 'onets:13': 'cab', 'ms1585:3': 'red', 'ts2:0': 'red', 'ts2:2': 'cream',
};
const BULBS = new Set(['palace:1', 'ts4:1', 'onets:13', 'paramount:0', 'b1540:3', 'e47:2', 'onets:11', 'w46c:0']);
// [corner style, outer tube, inner tube]
const NEON = { 'marriott:1': ['round', 'red', 'cream'], 'w46a:0': ['round', 'cream', 'copper'], 'astor:1': ['round', 'cream', 'copper'], 'e47:0': ['round', 'copper', 'cream'], 'b1500:3': ['step', 'cream', 'red'], 'onets:4': ['round', 'cab', 'red'], 'b1540:2': ['step', 'red', 'cab'] };

const WIPE = 1.15; // seconds

const sheetOf = (name) => ART[name];

/** Atlas rectangle of an artwork cropped to a sign's aspect, `age` 0..1 through its time on show, written at out[o]. */
function crop(out, o, art, aspect, age, still) {
  const A = art.w / art.h, [kx, ky] = art.keep || [.5, .5], z = art.pic ? (still ? [1, 1] : [1, .988]) : still ? [.985, .985] : art.zoom || [.98, .93], pan = (!still && art.pan) || [0, 0];
  const s = z[0] + (z[1] - z[0]) * age, fw = (aspect < A ? aspect / A : 1) * s, fh = (aspect > A ? A / aspect : 1) * s;
  const x = (1 - fw) * (kx + (age - .5) * pan[0] * .5), y = (1 - fh) * (ky + (age - .5) * pan[1] * .5);
  const S = art.sheet; out[o] = (art.x + x * art.w) / S; out[o + 1] = 1 - (art.y + (y + fh) * art.h) / S; out[o + 2] = fw * art.w / S; out[o + 3] = fh * art.h / S;
}

// ---------------------------------------------------------------------------------------------
// SCREEN FACES. One mesh for all artwork, one for the running text, one for the light on the ground, one for the bulbs.

class Faces {
  constructor(spec) { this.spec = spec; this.d = {}; for (const k in spec) this.d[k] = []; this.i = []; this.n = 0; }
  v(o) { for (const k in this.spec) this.d[k].push(...o[k]); return this.n++; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  mesh(name, mat) {
    const g = new THREE.BufferGeometry(); for (const k in this.spec) g.setAttribute(k, new THREE.Float32BufferAttribute(this.d[k], this.spec[k]));
    g.setIndex(this.i); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.name = name; m.frustumCulled = false; m.matrixAutoUpdate = false; return m;
  }
}

/** Same frame as Builder.wall(): (x along, y up, z out) to world. */
function frame(a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  return { len, n: [-uz, 0, ux], at: (x, y, z) => [a[0] + ux * x - uz * z, y, a[1] + uz * x + ux * z] };
}

// Per-sign numbers live in a small float texture, one row per sign:
// 0 rect of the sheet up now, 1 rect of the next, 2 wipe, 3 pattern now/next + colours now/next, 4 pattern centres, 5 pages + scales, 6 size in metres + bulbs.
const COLS = 7;
const artMaterial = (atlas, table, phase, chase) => new THREE.ShaderMaterial({
  uniforms: { ...U, uArt0: { value: atlas[0] }, uArt1: { value: atlas[1] }, uArt2: { value: atlas[2] }, uArt3: { value: atlas[3] }, uSign: { value: table }, uInk: { value: INKS.map((c) => new THREE.Color(TONE[c])) }, uPh: phase, uChase: chase },
  vertexShader: `
uniform highp sampler2D uSign;
attribute vec2 aM; attribute vec3 aS; attribute vec3 aBand;
varying vec4 vPos; varying vec4 vAB; varying vec4 vW; varying vec4 vE; varying vec4 vC; varying vec4 vP; varying vec3 vD; varying vec2 vG; varying vec3 vBand; varying vec3 vWp; varying vec3 vN;
vec4 signRow(int k){ return texelFetch(uSign,ivec2(k,int(aS.x+.5)),0); }
void main(){
  vec4 a=signRow(0), b=signRow(1);
  vPos=vec4(uv,aM); vAB=vec4(a.xy+uv*a.zw,b.xy+uv*b.zw); vW=signRow(2); vE=signRow(3); vC=signRow(4); vP=signRow(5); vD=signRow(6).xyz; vG=aS.yz; vBand=aBand; vN=normal;
  vec4 w=modelMatrix*vec4(position,1.); vWp=w.xyz; gl_Position=projectionMatrix*viewMatrix*w;
}`,
  fragmentShader: `
uniform sampler2D uArt0; uniform sampler2D uArt1; uniform sampler2D uArt2; uniform sampler2D uArt3; uniform vec3 uInk[${INKS.length}]; uniform vec4 uPh; uniform float uChase;
varying vec4 vPos; varying vec4 vAB; varying vec4 vW; varying vec4 vE; varying vec4 vC; varying vec4 vP; varying vec3 vD; varying vec2 vG; varying vec3 vBand; varying vec3 vWp; varying vec3 vN;
${GLSL_COMMON}
// The moving pattern behind a sheet. d is measured from its centre in sheet heights; uPh = turn, spread, drift (all 0..1).
vec3 pattern(float fx, float duo, vec2 d, float px, float live){
  int hi=int(floor((duo+.5)/16.)), lo=int(floor(mod(duo+.5,16.)));
  vec3 a=uInk[hi], b=uInk[lo]; vec4 ph=uPh*live; float v, w, duty=.5;
  if(fx<1.5){ float r=length(d)+1e-4; v=atan(d.y,d.x+1e-6)*1.9098593+ph.x; w=1.91*px/r; }
  else if(fx<2.5){ v=length(d)*5.-ph.y; w=5.*px; }
  else if(fx<3.5){ v=(d.x+d.y*.7)*5.-ph.z; w=5.*px; }
  else if(fx<4.5){ v=d.y*8.+ph.y*2.; w=8.*px; duty=.5+.22*sin(6.2831853*ph.x); }
  else { vec2 q=d*13.; vec2 id=floor(q); w=min(13.*px,.4)+.001; float r=.16+.22*(.5+.5*sin(id.x*.55+id.y*.35-6.2831853*ph.y));
    return mix(a,b,(1.-smoothstep(r-w,r+w,length(fract(q)-.5)))*.30+.35*(.5+.5*sin(d.x*3.+d.y*2.-6.2831853*ph.y))); }
  w=clamp(w*2.,.002,1.); float tri=abs(fract(v)-.5)*2.; return mix(a,b,mix(smoothstep(duty-w,duty+w,tri),smoothstep(0.,1.,tri),.7)); } // soft falls of light, not flat stripes
vec3 sheet(vec2 uv, float page, float fx, float duo, vec2 centre, float k, float live){
  vec2 dx=dFdx(uv), dy=dFdy(uv); vec4 t;
  if(page<.5) t=textureGrad(uArt0,uv,dx,dy); else if(page<1.5) t=textureGrad(uArt1,uv,dx,dy); else if(page<2.5) t=textureGrad(uArt2,uv,dx,dy); else t=textureGrad(uArt3,uv,dx,dy);
  if(fx<.5||t.a>.997) return t.rgb;
  return t.rgb+pattern(fx,duo,(uv-centre)*k,(length(dx)+length(dy))*k*.5,live)*(1.-t.a); }
void main(){
  vec2 vUv=vPos.xy, vM=vPos.zw; float led=vG.y;
  vec3 col=sheet(vAB.xy,vP.x,vE.x,vE.z,vC.xy,vP.z,led), next=sheet(vAB.zw,vP.y,vE.y,vE.w,vC.zw,vP.w,led);
  vec2 fu=fwidth(vUv); float aa=max(fu.x,fu.y)+.0004;
  vec2 d=vW.zw; float c=dot(vUv-.5,d)/max(abs(d.x)+abs(d.y),.001)+.5, f=c, ty=floor(vW.y+.5);
  if(ty>2.5){ float s=abs(d.x)>.5?vUv.y:vUv.x; f=c*.7+min(floor(s*6.),5.)*.06; }
  else if(ty>1.5) f=length(vUv-.5)*1.4142;
  else if(ty>.5){ f=fract(c*4.999); aa*=5.; }
  aa=min(aa,.02);
  col=mix(col,vBand,smoothstep(-aa,aa,vW.x-f));
  col=mix(col,next,smoothstep(-aa,aa,vW.x-.08-f));

  vec2 fm=fwidth(vM);
  if(vD.z>.5){ // a border of round bulbs running clockwise round the picture
    vec2 D=vD.xy, e=min(vM,D-vM); bool side=e.x<e.y; float inn=min(e.x,e.y), L=side?D.y:D.x, al=side?vM.y:vM.x, w=clamp(max(fm.x,fm.y),.002,.4);
    float n=max(3.,floor(L/1.05+.5)), u=al/L*n, id=floor(u), dir=(side?vM.x<D.x*.5:vM.y>D.y*.5)?1.:-1.;
    float on=step(fract(dir*id/3.-uChase+10.02),.34), r=length(vec2((fract(u)-.5)*L/n,inn-.52));
    vec3 lamp=mix(vec3(.34,.15,.04),vec3(1.12,.86,.48),on);
    col=mix(col,vec3(.035,.025,.022),1.-smoothstep(1.02-w,1.02+w,inn));
    col=mix(col,lamp,1.-smoothstep(.34-w,.34+w,r));
  }

  vec3 n=normalize(vN), V=uCam-vWp; float dist=length(V); V/=max(dist,.001);
  // Diodes and module seams, only where they are big enough on screen to be drawn cleanly.
  vec2 q=vM/.08, fq=fm/.08;
  float near=(1.-smoothstep(.16,.38,max(fq.x,fq.y)))*(1.-smoothstep(17.,26.,dist))*led;
  vec2 cell=abs(fract(q)-.5); float dotm=1.-smoothstep(.30,.47,max(cell.x,cell.y));
  col*=mix(1.,.42+.98*dotm,near);
  vec2 seam=abs(fract(vM/.96)-.5); col*=1.-.14*smoothstep(.484,.496,max(seam.x,seam.y))*near;
  // Painted boards: brush marks and the soft fall of the lamps along the top edge.
  float board=1.-led;
  vec2 vq=vUv-.5; col*=1.10-dot(vq,vq)*.62; // lit from the middle, like a real panel or a lamp-lit board
  col*=1.-board*.22*(1.-vUv.y);
  col*=vG.x*mix(mix(.74,1.,smoothstep(0.,.45,abs(dot(V,n)))),1.,board);
  col+=vec3(.022,.024,.030);
  gl_FragColor=vec4(aerial(col,vWp),1.);
}`,
});

/** The modelled bulbs on the frames: three circuits, one lit at a time. aI = circuit, height on the dome. */
const bulbMaterial = (chase) => new THREE.ShaderMaterial({
  uniforms: { ...U, uChase: chase },
  vertexShader: `
uniform float uChase; attribute vec2 aI; varying vec3 vL; varying vec3 vWp;
void main(){ float on=step(fract(aI.x/3.-uChase+10.02),.34); vL=mix(vec3(.52,.27,.09),vec3(1.85,1.42,.80),on)*mix(.62,1.,aI.y);
  vec4 w=modelMatrix*vec4(position,1.); vWp=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `
varying vec3 vL; varying vec3 vWp;
${GLSL_COMMON}
void main(){ gl_FragColor=vec4(aerial(vL,vWp),1.); }`,
});

// ---------------------------------------------------------------------------------------------
// RUNNING TEXT. A real 5x7 lamp alphabet, one texel per lamp.
const LAMPS = 11;
const FONT5 = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31],
  I: [14, 4, 4, 4, 4, 4, 14], K: [17, 18, 20, 24, 20, 18, 17], M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 27, 17], Y: [17, 17, 10, 4, 4, 4, 4],
  2: [14, 17, 1, 2, 4, 8, 31], 3: [31, 2, 4, 2, 1, 17, 14], 4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8],
  '*': [0, 4, 14, 31, 14, 4, 0], ' ': [0, 0, 0, 0, 0, 0, 0],
};
function textStrip(cols) {
  const words = []; for (let k = 0; k < 3; k++) words.push('TIMES SQUARE', `W ${42 + k * 2} ST`, 'BROADWAY', '7 AV', 'NEW YORK', `W ${43 + k * 2} ST`);
  const used = words.reduce((s, w) => s + w.length * 6 - 1, 0), gap = (cols - used) / words.length, data = new Uint8Array(cols * LAMPS);
  const put = (ch, x) => { const m = FONT5[ch]; for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (m[r] >> (4 - c) & 1) data[(LAMPS - 3 - r) * cols + (((x + c) % cols) + cols) % cols] = 255; };
  let x = 0;
  for (const w of words) { for (let i = 0; i < w.length; i++) put(w[i], Math.round(x) + i * 6); x += w.length * 6 - 1; put('*', Math.round(x + gap / 2 - 2.5)); x += gap; }
  const t = new THREE.DataTexture(data, cols, LAMPS, THREE.RedFormat, THREE.UnsignedByteType);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

const textMaterial = (tex, cols, scroll) => new THREE.ShaderMaterial({
  uniforms: { ...U, uText: { value: tex }, uScroll: scroll },
  vertexShader: `
uniform vec2 uScroll[4]; attribute vec2 aC; attribute float aRun; varying vec2 vC; varying vec2 vS; varying vec3 vWp;
void main(){ vC=aC; vS=uScroll[int(aRun+.5)]; vec4 w=modelMatrix*vec4(position,1.); vWp=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `
uniform sampler2D uText; varying vec2 vC; varying vec2 vS; varying vec3 vWp;
${GLSL_COMMON}
void main(){
  const vec2 size=vec2(${cols}.,${LAMPS}.);
  vec2 fw=fwidth(vC); float near=1.-smoothstep(.20,.50,max(fw.x,fw.y));
  vec2 id=(floor(vC)+.5+vec2(vS.x,0.))/size;
  float lamp=mix(textureLod(uText,id,0.).r,textureLod(uText,id+vec2(1./size.x,0.),0.).r,vS.y);
  float far=texture2D(uText,(vC+vec2(vS.x+vS.y,0.))/size).r;
  float bulb=1.-smoothstep(.28,.45,length(fract(vC)-.5));
  vec3 amber=vec3(1.,.50,.10), off=vec3(.045,.032,.026);
  vec3 c=mix(off+amber*far*1.45, off*(.6+bulb*.9)+amber*lamp*(bulb*2.3+.16), near);
  gl_FragColor=vec4(aerial(c,vWp),1.);
}`,
});

const spillMaterial = (N, tint) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  uniforms: { uCam: U.uCam, uTint: tint },
  vertexShader: `uniform vec3 uTint[${N}]; attribute float aId; varying vec2 vUv; varying vec3 vT; varying vec3 vWp;
void main(){ vUv=uv; vT=uTint[int(aId+.5)]; vec4 w=modelMatrix*vec4(position,1.); vWp=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform vec3 uCam; varying vec2 vUv; varying vec3 vT; varying vec3 vWp;
void main(){ float x=smoothstep(0.,.40,vUv.x)*(1.-smoothstep(.60,1.,vUv.x)), y=smoothstep(0.,.14,vUv.y)*pow(1.-min(vUv.y,1.),1.7)*1.35;
  gl_FragColor=vec4(vT*.09*x*y*exp(-length(vWp-uCam)*.005),1.); }`,
});

// ---------------------------------------------------------------------------------------------
// STEEL.

/**
 * One flat cabinet in a wall() frame. Returns where the lit face goes, plus the frame's width f and front D.
 * colour = palette name of the frame; lamps = goose-neck lamps over the head; neon leaves the bead dark.
 */
function cabinet(b, u0, u1, y0, y1, { colour, poster, walk, lamps, neon }) {
  const W = u1 - u0, H = y1 - y0, cx = (u0 + u1) / 2, D = W * H > 400 ? 1 : W * H > 170 ? .8 : .62, back = D * .34;
  const f = Math.max(.42, Math.min(.86, Math.min(W, H) * .04)) * (poster ? 1.12 : 1), depth = D - back, mid = (D + back) / 2;
  b.paint(PAL.ink, { k: 1.1 }).box({ w: W - .1, h: H - .1, d: D - .14 - back, x: cx, y: y0 + .05, z: (back + D - .14) / 2 });
  // Stand-off beams between wall and cabinet.
  const n = Math.max(2, Math.round(W / 9)), beams = Math.max(1, Math.round(H / 14));
  b.paint(PAL.slate);
  for (let i = 0; i < n; i++) { const x = u0 + .8 + (W - 1.6) * i / (n - 1); b.box({ w: .36, h: .4, d: back + .1, x, y: y0 + .22, z: back / 2 }); b.box({ w: .36, h: .4, d: back + .1, x, y: y1 - .62, z: back / 2 }); }
  for (let i = 1; i < beams; i++) for (const x of [u0 + .3, u1 - .3]) b.box({ w: .5, h: .34, d: back + .1, x, y: y0 + H * i / beams, z: back / 2 });
  // Frame: heavy painted members with a broad chamfer, then a bead of the opposite value against the picture.
  const pale = colour === 'cream', ch = Math.min(.14, f * .24);
  b.paint(PAL[colour], { gloss: .1, k: colour === 'soot' ? 1.05 : 1 });
  b.box({ w: W, h: f, d: depth, x: cx, y: y0, z: mid, ch }); b.box({ w: W, h: f, d: depth, x: cx, y: y1 - f, z: mid, ch });
  b.box({ w: f, h: H - f * 2 + .06, d: depth, x: u0 + f / 2, y: y0 + f - .03, z: mid, ch }); b.box({ w: f, h: H - f * 2 + .06, d: depth, x: u1 - f / 2, y: y0 + f - .03, z: mid, ch });
  const t = .13, zb = D - .06; b.paint(neon ? PAL.ink : pale ? PAL.oxblood : colour === 'soot' ? PAL.ochre : PAL.cream, { gloss: .1, k: .95 });
  b.box({ w: W - f * 2, h: t, d: .07, x: cx, y: y0 + f, z: zb }); b.box({ w: W - f * 2, h: t, d: .07, x: cx, y: y1 - f - t, z: zb });
  b.box({ w: t, h: H - f * 2 - t * 2, d: .07, x: u0 + f + t / 2, y: y0 + f + t, z: zb }); b.box({ w: t, h: H - f * 2 - t * 2, d: .07, x: u1 - f - t / 2, y: y0 + f + t, z: zb });
  // Rain flashing over the head.
  b.paint(PAL.slate, { k: .9, gloss: .15 }).box({ w: W + .3, h: .18, d: D + .12, x: cx, y: y1 + .02, z: (D + .12) / 2, ch: .05 });

  if (walk) {
    const y = y0 - .78, out = D + .82, bays = Math.max(3, Math.round(W / 5.6));
    b.paint(PAL.soot, { gloss: .1 }).box({ w: W + .5, h: .12, d: out, x: cx, y, z: out / 2, ch: .03 });
    b.box({ w: W + .5, h: .24, d: .06, x: cx, y: y + .12, z: out - .04 });
    b.paint(PAL.slate); b.box({ w: W + .5, h: .07, d: .07, x: cx, y: y + 1.02, z: out - .06 });
    for (let i = 0; i <= bays; i++) {
      const x = u0 + W * i / bays; b.box({ w: .07, h: .96, d: .07, x, y: y + .1, z: out - .06 });
      b.at({ x, y: y + .02, ry: -PI / 2 }, () => b.extrude([[0, 0], [out - .12, 0], [out - .12, -.12], [.12, -1.05], [0, -1.05]], .11));
    }
  }
  if (lamps) {
    const k = Math.max(3, Math.round(W / 5.4));
    for (let i = 0; i < k; i++) {
      const x = u0 + W * (i + .5) / k;
      b.paint(PAL.soot, { gloss: .1 }).tube([[x, y1 - .1, D - .16], [x, y1 + .62, D + .22], [x, y1 + .74, D + .86], [x, y1 + .42, D + 1.24]], .06, 5);
      b.at({ x, y: y1 + .36, z: D + 1.28, rx: .55 }, () => {
        b.paint(PAL.bottle, { gloss: .2 }).lathe([[.09, .16], [.17, .07], [.42, -.19]], 9);
        b.paint(PAL.lamp, { glow: 1.25 }); const disc = []; for (let j = 0; j < 9; j++) { const a = j / 9 * TAU; disc.push([Math.cos(a) * .35, -.2, Math.sin(a) * .35]); } b.face(disc, [0, -1, 0]);
      });
    }
  } else if (poster) { // high boards: one plain trough light along the head
    b.paint(PAL.soot).box({ w: W * .92, h: .2, d: .28, x: cx, y: y1 + .24, z: D + .5, ch: .05 }); b.paint(PAL.lamp, { glow: 1.1 }).box({ w: W * .9, h: .04, d: .18, x: cx, y: y1 + .19, z: D + .5 });
    b.paint(PAL.soot); for (const x of [u0 + W * .15, cx, u1 - W * .15]) b.box({ w: .1, h: .1, d: .62, x, y: y1 + .29, z: D + .2 });
  }
  const e = f + t - .02; return { x0: u0 + e, x1: u1 - e, y0: y0 + e, y1: y1 - e, z: D - .07, f, D };
}

/** Two bent glass tubes run round the frame: 'round' corners, or 'step' corners cut like a deco parapet. */
function neonOutline(b, u0, u1, y0, y1, { f, D }, [style, outer, inner]) {
  const loop = (inset, r) => {
    const a0 = u0 + inset, a1 = u1 - inset, b0 = y0 + inset, b1 = y1 - inset, m = (a0 + a1) / 2, z = D + r + .01, pts = [[m, b0, z]];
    if (style === 'round') {
      const R = Math.min(1.5, (y1 - y0) * .12) - inset * .6;
      for (const [cx, cy, s] of [[a1 - R, b0 + R, -PI / 2], [a1 - R, b1 - R, 0], [a0 + R, b1 - R, PI / 2], [a0 + R, b0 + R, PI]]) for (let i = 0; i <= 4; i++) { const t = s + i / 4 * PI / 2; pts.push([cx + Math.cos(t) * R, cy + Math.sin(t) * R, z]); }
    } else {
      const s = .75; pts.push([a1 - s * 2, b0, z], [a1 - s * 2, b0 + s, z], [a1 - s, b0 + s, z], [a1 - s, b0 + s * 2, z], [a1, b0 + s * 2, z], [a1, b1 - s * 2, z], [a1 - s, b1 - s * 2, z], [a1 - s, b1 - s, z], [a1 - s * 2, b1 - s, z], [a1 - s * 2, b1, z],
        [a0 + s * 2, b1, z], [a0 + s * 2, b1 - s, z], [a0 + s, b1 - s, z], [a0 + s, b1 - s * 2, z], [a0, b1 - s * 2, z], [a0, b0 + s * 2, z], [a0 + s, b0 + s * 2, z], [a0 + s, b0 + s, z], [a0 + s * 2, b0 + s, z], [a0 + s * 2, b0, z]);
    }
    pts.push([m, b0, z]); return pts;
  };
  const glow = (c) => (c === 'cream' ? 1.4 : c === 'cab' ? 1.6 : 1.9);
  b.paint(PAL[outer], { glow: glow(outer) }).tube(loop(f * .30, .085), .085, 5); b.paint(PAL[inner], { glow: glow(inner) }).tube(loop(f * .78, .065), .065, 5);
}

/** Round bulbs set along the middle of the frame, about 1.35 m apart, always a multiple of three so the chase has no seam. */
function bulbBorder(faces, at, u0, u1, y0, y1, { f, D }) {
  const x0 = u0 + f / 2, x1 = u1 - f / 2, b0 = y0 + f / 2, b1 = y1 - f / 2, w = x1 - x0, h = b1 - b0, P = 2 * (w + h), n = Math.round(P / 1.35 / 3) * 3, r = Math.min(.2, f * .36), S = 5;
  for (let i = 0; i < n; i++) {
    let s = P * i / n, x, y; // clockwise from the top left corner
    if (s < w) { x = x0 + s; y = b1; } else if ((s -= w) < h) { x = x1; y = b1 - s; } else if ((s -= h) < w) { x = x1 - s; y = b0; } else { x = x0; y = b0 + s - w; }
    const ringOf = (rad, z, k) => { const o = []; for (let j = 0; j < S; j++) { const a = j / S * TAU + .3; o.push(faces.v({ position: at(x + Math.cos(a) * rad, y + Math.sin(a) * rad, D + z), aI: [i % 3, k] })); } return o; };
    const A = ringOf(r, -.01, 0), B = ringOf(r * .74, r * .62, .75), c = faces.v({ position: at(x, y, D + r * .95), aI: [i % 3, 1] });
    for (let j = 0; j < S; j++) { const k = (j + 1) % S; faces.quad(A[j], A[k], B[k], B[j]); faces.i.push(B[j], B[k], c); }
  }
}

/** Convex footprint pushed outward by d. */
function grow(poly, d) {
  const n = poly.length, N = poly.map((a, i) => { const q = poly[(i + 1) % n], l = Math.hypot(q[0] - a[0], q[1] - a[1]); return [-(q[1] - a[1]) / l, (q[0] - a[0]) / l]; });
  return poly.map((p, i) => { const a = N[(i + n - 1) % n], b = N[i], k = d / (1 + a[0] * b[0] + a[1] * b[1]); return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k]; });
}

export function build(ctx) {
  const atlas = drawAtlas(ctx.low);
  const art = new Faces({ position: 3, normal: 3, uv: 2, aM: 2, aS: 3, aBand: 3 });
  const text = new Faces({ position: 3, aC: 2, aRun: 1 });
  const spill = new Faces({ position: 3, uv: 2, aId: 1 }), bulbs = new Faces({ position: 3, aI: 2 });
  const signs = [], rgb = (c) => { const k = new THREE.Color(PAL[c]); return [k.r, k.g, k.b]; };

  const register = (key, fw, fh) => {
    const board = BOARD[key], s = SHOW[key] || { list: ['stekoSquare', 'putSquare'], off: 0, wipe: [0, 1, 0], band: 'cream' };
    signs.push({ aspect: fw / fh, fw, fh, bulbs: !board && s.bulbs ? 1 : 0, board: board ? sheetOf(board) : null, list: s.list.map(sheetOf), off: s.off, wipe: s.wipe, tinted: new THREE.Color() });
    return { id: signs.length - 1, gain: board ? 1.06 : 1.66 + (signs.length % 3) * .07, led: board ? 0 : 1, band: rgb(board ? 'cream' : s.band) };
  };
  const throwLight = (at, x0, x1, depth, id) => {
    const y = CURB + .045, v = (x, z, u, w) => spill.v({ position: at(x, y, z), uv: [u, w], aId: [id] });
    spill.quad(v(x0, .3, 0, 0), v(x1, .3, 1, 0), v(x1, depth, 1, 1), v(x0, depth, 0, 1));
  };

  // The strip is cut to run round the 42nd Street tower without a join.
  const TEXT_D = .5, LIP = .12, ring = grow(BUILDINGS.onets.poly, TEXT_D), zip = BUILDINGS.onets.signs.find((s) => s[5] === 'zipper');
  const around = ring.reduce((s, a, i) => { const q = ring[(i + 1) % ring.length]; return s + Math.hypot(q[0] - a[0], q[1] - a[1]); }, 0);
  const cols = Math.round(around / ((zip[4] - zip[3] - LIP * 2) / LAMPS)), strip = textStrip(cols);
  const textQuad = (at, x0, x1, y0, y1, z, c0, c1, run) => {
    const v = (x, y, c, r) => text.v({ position: at(x, y, z), aC: [c, r], aRun: [run] });
    text.quad(v(x0, y0, c0, 0), v(x1, y0, c1, 0), v(x1, y1, c1, LAMPS), v(x0, y1, c0, LAMPS));
  };

  for (const [name, bd] of Object.entries(BUILDINGS)) {
    if (!bd.signs.length) continue;
    const b = new Builder(); let run = 0, zipped = false;
    bd.signs.forEach(([w, u0, u1, y0, y1, kind], i) => {
      const a = bd.poly[w], q = bd.poly[(w + 1) % bd.poly.length], fr = frame(a, q), W = u1 - u0, H = y1 - y0;

      if (kind === 'zipper') {
        if (zipped) return; zipped = true;
        b.paint(PAL.ink).prism(grow(bd.poly, TEXT_D - .06), y0 + .02, y1 - .02);
        for (const y of [y0, y1 - LIP]) b.paint(PAL.soot, { gloss: .12 }).prism(grow(bd.poly, .66), y, y + LIP, { bottom: true });
        b.paint(PAL.steel, { gloss: .25, k: .85 }).prism(grow(bd.poly, .74), y1, y1 + .07, { bottom: true });
        b.paint(PAL.slate, { gloss: .1 }).prism(grow(bd.poly, .46), y0 - .16, y0, { bottom: true });
        let c = 0;
        ring.forEach((p, k) => { const s = frame(p, ring[(k + 1) % ring.length]), e = c + s.len / around * cols; textQuad(s.at, 0, s.len, y0 + LIP, y1 - LIP, 0, c, e, 0); c = e; });
        return;
      }
      if (kind === 'ticker') {
        run++;
        const D = .58, lip = .2, cx = (u0 + u1) / 2;
        b.wall(a, q, () => {
          b.paint(PAL.ink).box({ w: W - .1, h: H - .1, d: D - .06, x: cx, y: y0 + .05, z: (D - .06) / 2 });
          b.paint(PAL.soot, { gloss: .12 }); b.box({ w: W + .1, h: lip, d: D + .16, x: cx, y: y0, z: (D + .16) / 2, ch: .05 }); b.box({ w: W + .1, h: lip, d: D + .16, x: cx, y: y1 - lip, z: (D + .16) / 2, ch: .05 });
          for (const x of [u0 + .1, u1 - .1]) b.box({ w: .24, h: H - lip * 2, d: D + .1, x, y: y0 + lip, z: (D + .1) / 2, ch: .05 });
          b.paint(PAL.steel, { gloss: .25, k: .85 }).box({ w: W + .2, h: .06, d: D + .24, x: cx, y: y1 + .01, z: (D + .24) / 2 });
        });
        const cell = (H - lip * 2) / LAMPS, c0 = run * 131;
        textQuad(fr.at, u0 + .2, u1 - .2, y0 + lip, y1 - lip, D, c0, c0 + (W - .4) / cell, run);
        return;
      }

      // Lamps need clear air over the head, a catwalk needs it under the foot.
      const key = `${name}:${i}`, poster = kind === 'poster', near = (gap) => bd.signs.some((s, j) => j !== i && s[0] === w && s[1] < u1 && s[2] > u0 && gap(s)); let r;
      const under = near((s) => s[4] <= y0 && y0 - s[4] < 1.8), over = near((s) => s[3] >= y1 && s[3] - y1 < 3.2);
      b.wall(a, q, () => {
        r = cabinet(b, u0, u1, y0, y1, { colour: FRAMES[key] || 'soot', poster, walk: !poster && W >= 18 && !under, lamps: poster && y1 < 40 && !over, neon: !!NEON[key] });
        if (NEON[key]) neonOutline(b, u0, u1, y0, y1, r, NEON[key]);
      });
      if (BULBS.has(key)) bulbBorder(bulbs, fr.at, u0, u1, y0, y1, r);
      const fw = r.x1 - r.x0, fh = r.y1 - r.y0, S = register(key, fw, fh);
      const v = (x, y, s, t) => art.v({ position: fr.at(x, y, r.z), normal: fr.n, uv: [s, t], aM: [s * fw, t * fh], aS: [S.id, S.gain, S.led], aBand: S.band });
      art.quad(v(r.x0, r.y0, 0, 0), v(r.x1, r.y0, 1, 0), v(r.x1, r.y1, 1, 1), v(r.x0, r.y1, 0, 1));
      if (!poster && y0 <= 16 && W * H > 200) throwLight(fr.at, u0 - W * .08, u1 + W * .08, Math.min(20, 5 + H * .5), S.id);
    });
    ctx.add('signs-' + name, b);
  }

  // The curved corner screen. t is the bearing in the xz plane; seen from the square, left is the larger t.
  {
    const { x, z, r, y0, y1 } = DRUM, b = new Builder(), T0 = 308 * PI / 180, T1 = 118 * PI / 180, H = y1 - y0, SEG = 48;
    b.at({ x, z }, () => {
      const c = (hex, rad, y, h, o, r2 = rad) => b.paint(hex, o).cyl({ r: rad, r2, h, y, seg: SEG });
      c(PAL.ink, r - .16, y0 - .1, H + .2, { k: 1.1 });
      // Foot: soffit, taper, deep ledge. Head: deep ledge, blocking course, lid.
      c(PAL.slate, r - .7, y0 - 1.25, .5, { k: .85 }, r - .1); c(PAL.soot, r + .5, y0 - .75, .5, { gloss: .12 }); c(PAL.steel, r + .3, y0 - .25, .13, { gloss: .25, k: .8 }); c(PAL.soot, r + .16, y0 - .12, .34, { gloss: .1 });
      c(PAL.soot, r + .16, y1 - .22, .34, { gloss: .1 }); c(PAL.steel, r + .3, y1 + .12, .13, { gloss: .25, k: .8 }); c(PAL.soot, r + .5, y1 + .25, .55, { gloss: .12 }); c(PAL.slate, r + .1, y1 + .8, .6, { k: .9 }, r - .1);
      const upright = (deg, w, d, hex) => { const t = deg * PI / 180; b.paint(hex, { gloss: .12 }).at({ x: Math.cos(t) * (r - .1), z: Math.sin(t) * (r - .1), ry: PI / 2 - t }, () => b.box({ w, h: H - .4, d, y: y0 + .2, ch: Math.min(w, d) * .2 })); };
      for (const t of [309.4, 116.6]) upright(t, .5, .62, PAL.soot);
      for (const t of [316, 322, 110, 104]) upright(t, .18, .3, PAL.slate);
    });
    ctx.add('signs-drum', b);
    const arc = (T0 - T1) * r, h0 = y0 + .22, h1 = y1 - .22, S = register('drum', arc, h1 - h0); let pa = 0, pb = 0;
    for (let i = 0; i <= SEG; i++) {
      const s = i / SEG, t = T0 + (T1 - T0) * s, cx = Math.cos(t), cz = Math.sin(t);
      const v = (y, k) => art.v({ position: [x + cx * r, y, z + cz * r], normal: [cx, 0, cz], uv: [s, k], aM: [s * arc, k * (h1 - h0)], aS: [S.id, S.gain, S.led], aBand: S.band });
      const a = v(h0, 0), q = v(h1, 1); if (i) art.quad(pa, a, q, pb); pa = a; pb = q;
    }
    const m = (T0 + T1) / 2, ox = Math.cos(m), oz = Math.sin(m), o = [x + ox * (r - 1), z + oz * (r - 1)];
    throwLight(frame([o[0] - oz * 13, o[1] + ox * 13], [o[0] + oz * 13, o[1] - ox * 13]).at, 0, 26, 20, S.id);
    const solid = []; for (let i = 0; i < 16; i++) { const t = -i / 16 * TAU; solid.push([x + Math.cos(t) * (r - .42), z + Math.sin(t) * (r - .42)]); }
    ctx.casters.prism(solid, y0, y1, { bottom: true });
  }

  // -------------------------------------------------------------------------------------------
  const N = signs.length, data = new Float32Array(N * COLS * 4), table = new THREE.DataTexture(data, COLS, N, THREE.RGBAFormat, THREE.FloatType);
  const tint = { value: signs.map((s) => s.tinted) }, scroll = { value: [0, 1, 2, 3].map(() => new THREE.Vector2()) }, phase = { value: new THREE.Vector4() }, chase = { value: 0 };
  const put = (i, k, x, y, z, w) => { const o = (i * COLS + k) * 4; data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = w; };
  const pair = (i, p, q) => { put(i, 3, p.kind, q.kind, p.duo, q.duo); put(i, 4, p.cx, p.cy, q.cx, q.cy); put(i, 5, p.page, q.page, p.k, q.k); };
  signs.forEach((s, i) => {
    put(i, 6, s.fw, s.fh, s.bulbs, 0); if (!s.board) return;
    for (const k of [0, 1]) crop(data, (i * COLS + k) * 4, s.board, s.aspect, .5, true);
    put(i, 2, -1, 0, 1, 0); pair(i, s.board, s.board); s.tinted.copy(s.board.rgb);
  });
  ctx.scene.add(art.mesh('screens', artMaterial(atlas, table, phase, chase)), bulbs.mesh('sign-bulbs', bulbMaterial(chase)), text.mesh('running-text', textMaterial(strip, cols, scroll)));
  const pools = spill.mesh('screen-light', spillMaterial(N, tint)); pools.renderOrder = 3; ctx.scene.add(pools);

  // All timing is done here in double precision, so the shaders only ever see small numbers.
  const SPEED = [13, 9, 12, 10]; // lamps per second
  const update = (t) => {
    for (let i = 0; i < N; i++) {
      const s = signs[i]; if (s.board) continue;
      const L = s.list.length, T = t + s.off, n = Math.floor(T / HOLD), a = T - n * HOLD, life = HOLD + WIPE;
      const now = s.list[n % L], next = s.list[(n + 1) % L], p = Math.max(0, (a - HOLD + WIPE) / WIPE), e = p * p * (3 - 2 * p);
      const o = i * COLS * 4; crop(data, o, now, s.aspect, (a + WIPE) / life, false); crop(data, o + 4, next, s.aspect, Math.max(0, a - HOLD + WIPE) / life, false);
      put(i, 2, p > 0 ? e * 1.14 - .02 : -1, s.wipe[0], s.wipe[1], s.wipe[2]); pair(i, now, next);
      s.tinted.copy(now.rgb).lerp(next.rgb, e);
    }
    table.needsUpdate = true;
    phase.value.set((t * .25) % 1, (t * .35) % 1, (t * .40) % 1, 0); chase.value = Math.floor((t * 5) % 3) / 3;
    for (let i = 0; i < 4; i++) { const c = (t * SPEED[i]) % cols, f = Math.floor(c); scroll.value[i].set(f, c - f); }
  };
  update(0); ctx.tick(update);
}
