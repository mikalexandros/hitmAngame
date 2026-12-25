// SMALL THINGS IN THE RIGHT HAND of people in the street. moves.js says when they are there, paths.js who has them, play.js draws them (Street.items).
// Every thing is modelled where a closed hand has it: origin in the ring of the fingers, +y out past the thumb, +z the way the fingers go, +x out of the palm.
import * as THREE from 'three';
import { PAL } from './style.js';
import { mix } from './kit.js';
import { CANE, NECK } from './moves.js';

const lerp = (a, b, k) => a + (b - a) * k;
/** From the wrist bone (fingers down -y, palm +x, thumb +z) to the ring of the fingers. */
const grip = (x = .042, y = -.088, z = .004) => new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z), flat = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z), CARD = mix(PAL.camel, PAL.umber, .22);

/** name -> { cap: most of them at once, at: place in the hand, make(b): the model } */
export const ITEMS = {
  cup: { cap: 48, at: grip(), make(b) { // paper cup, card sleeve, dark lid
    b.paint(PAL.bone); b.lathe([[.002, -.058], [.027, -.058], [.028, -.052], [.0375, .046]], 14); b.paint(CARD); b.lathe([[.0315, -.030], [.0360, .018]], 14, { capStart: false, capEnd: false });
    b.paint(PAL.soot, { gloss: .25 }); b.lathe([[.0395, .044], [.0400, .050], [.0365, .056], [.0335, .057], [.0325, .052], [.002, .052]], 14);
  } },
  cane: { cap: 20, at: grip(.036), make(b) { // a plain stick: the handle through the fist, the shaft down before it
    b.paint(mix(PAL.umber, PAL.rust, .30), { gloss: .35 }); b.tube([[0, -.072, .010], [0, -.060, .001], [0, -.020, -.002], [0, .022, 0], [0, .044, .008], [0, NECK, .030], [0, NECK, .070], [0, NECK, .30], [0, NECK, CANE - .016]], (k) => (k < .10 ? .0125 : .0095), 7);
    b.at({ y: NECK, rx: Math.PI / 2 }, () => { b.paint(PAL.ochre, { gloss: .55 }); b.lathe([[.0100, .076], [.0122, .078], [.0122, .090], [.0100, .092]], 8, { capStart: false, capEnd: false }); b.paint(PAL.ink); b.lathe([[.0095, CANE - .036], [.0130, CANE - .030], [.0135, CANE], [.002, CANE]], 8, { capStart: false }); });
  } },
  map: { cap: 16, at: flat(.020, 0, 0), make(b) { // folds, and both hands. It reaches from the right hand (z = 0) to the left (z = -.27)
    const F = [.050, -.045, -.140, -.235, -.330], fold = (k) => (k % 2 ? .012 : 0), on = (z) => { let i = 0; while (i < 3 && z < F[i + 1]) i++; return lerp(fold(i), fold(i + 1), (z - F[i]) / (F[i + 1] - F[i])); };
    /** A band across the paper, z0 to z1, its edges y0..y1 going to y2..y3; cut at the folds so that it lies on them. */
    const band = (z0, z1, y0, y1, y2, y3, x, s) => { const cut = [z0, ...F.filter((f) => f < z0 - .002 && f > z1 + .002), z1], k = (z) => (z - z0) / (z1 - z0); for (let i = 0; i + 1 < cut.length; i++) { const a = cut[i], c = cut[i + 1]; b.quad([x + on(a), lerp(y0, y2, k(a)), a], [x + on(a), lerp(y1, y3, k(a)), a], [x + on(c), lerp(y1, y3, k(c)), c], [x + on(c), lerp(y0, y2, k(c)), c], [s, 0, 0]); } };
    b.paint(mix(PAL.cream, PAL.copper, .10)); band(F[0], F[4], -.105, -.325, -.105, -.325, .0012, 1); b.paint(PAL.bone); band(F[0], F[4], -.105, -.325, -.105, -.325, -.0012, -1); // printed side to the reader
    b.paint(mix(PAL.copper, PAL.cream, .35)); band(.010, -.080, -.135, -.225, -.165, -.245, .0022, 1); b.paint(mix(PAL.glassBlue, PAL.steel, .5)); band(-.280, -.330, -.115, -.117, -.115, -.320, .0022, 1);
    b.paint(PAL.rust); band(.044, -.324, -.205, -.211, -.236, -.242, .0032, 1); band(-.120, -.127, -.115, -.315, -.115, -.315, .0032, 1); band(-.200, -.206, -.115, -.315, -.115, -.315, .0032, 1);
  } },
  snack: { cap: 16, at: grip(.040), make(b) { // half a roll in paper
    b.paint(PAL.bone); b.lathe([[.002, -.070], [.020, -.066], [.029, -.040], [.032, .012], [.034, .030]], 12, { capEnd: false }); b.paint(mix(PAL.ochre, PAL.camel, .4), { gloss: .15 }); b.lathe([[.028, .004], [.0295, .040], [.024, .062], [.012, .071], [.002, .072]], 12, { capStart: false }); b.paint(PAL.bottle, { k: 1.3 }); b.lathe([[.0300, .034], [.0318, .040], [.0300, .046]], 12, { capStart: false, capEnd: false });
  } },
  bottle: { cap: 16, at: grip(.040), make(b) { b.paint(mix(PAL.glassBlue, PAL.white, .42), { gloss: .7 }); b.lathe([[.002, -.105], [.026, -.105], [.030, -.098], [.030, .040], [.027, .062], [.013, .086], [.012, .096]], 14); b.paint(mix(PAL.denim, PAL.white, .15)); b.lathe([[.0306, -.045], [.0306, .018]], 14, { capStart: false, capEnd: false }); b.paint(PAL.white); b.lathe([[.0135, .094], [.0135, .110], [.002, .111]], 10, { capStart: false }); } },
};
