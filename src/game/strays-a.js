// STREET CHARACTERS, PART A: `looming` (a huge man who comes right up to you) and `twitch` (thin, fast, never still).
// Model space: soles on y = 0, facing +z, +x is their left. Everything is modelled and performed in code.
//
// For the engineer:
//  - STRAYS_A = { looming: [3 looks], twitch: [3 looks] }; the looks of one character share `bones` and `clips`.
//  - A clip has frames, dur, once, pose. Extra fields: stride (metres per loop; NEGATIVE = the body travels backwards while facing you),
//    ends (the clip a once-clip runs into; otherwise 'stand'), hit (phase 0..1 of a kick, slap or stamp), hand ({side,y,z}: palm in metres above their soles and ahead of their feet).
//    as (this clip is another take of that one and may stand in for it), touch (true | 'l' | 'r': contact with the own body is meant, see body.js),
//    slide (metres to their left per loop) and turn (radians to their left per loop): the feet are planted, so carry the body exactly that far per loop,
//    wall (metres from the wall to the feet; wallLean stands with its back to it, wallHand with the palm of `side` on it, window looks into it).
//  - A look with pack: true carries something on the back and cannot lean on a wall.
//  - Once-clips never move the body for good: every step out is stepped back. Loops that are not idles start in their own pose: fade in over .2-.35 s.
//  - Clips named *R, and flinch2, cower2, flee2, fall2, dead2, are exact mirrors.
import * as THREE from 'three';
import { PAL } from '../style.js';
import { Builder, ring, mix } from '../kit.js';
import { HAND, buildHand as sculptHand, features as clay, face as someone, faceRows, browLine } from '../anatomy.js';

// ───────────────────────── small maths (as in people.js) ─────────────────────────
const PI = Math.PI, TAU = PI * 2, HALF = PI / 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const bell = (d, w) => Math.exp(-(d * d) / (w * w));
const smax = (a, b, k = .06) => (a + b + Math.sqrt((a - b) * (a - b) + k * k)) / 2;
const spow = (x, e) => Math.sign(x) * Math.abs(x) ** e;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Smooth curve through rows [t, v0, v1, ...] with no overshoot. Returns t => [v0, v1, ...]. */
function curve(K) {
  const n = K.length, m = K[0].length - 1, D = [], M = [];
  for (let i = 0; i < n - 1; i++) D.push(Array.from({ length: m }, (_, c) => (K[i + 1][c + 1] - K[i][c + 1]) / (K[i + 1][0] - K[i][0])));
  for (let i = 0; i < n; i++) M.push(Array.from({ length: m }, (_, c) => {
    if (i === 0) return D[0][c]; if (i === n - 1) return D[n - 2][c];
    const a = D[i - 1][c], b = D[i][c]; return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  }));
  return (t) => {
    if (t <= K[0][0]) return K[0].slice(1); if (t >= K[n - 1][0]) return K[n - 1].slice(1);
    let i = 0; while (t > K[i + 1][0]) i++;
    const h = K[i + 1][0] - K[i][0], s = (t - K[i][0]) / h, s2 = s * s, s3 = s2 * s, o = [];
    for (let c = 0; c < m; c++) o.push((2 * s3 - 3 * s2 + 1) * K[i][c + 1] + (s3 - 2 * s2 + s) * h * M[i][c] + (3 * s2 - 2 * s3) * K[i + 1][c + 1] + (s3 - s2) * h * M[i + 1][c]);
    return o;
  };
}
/** A performance track over phase 0..1. Loops wrap without a seam; once-tracks ease in and out of their ends. */
function track(K, loop) {
  if (loop && K.length > 1 && K[K.length - 1][0] > .999) K = K.slice(0, -1); // a loop's last key is its first one again
  if (K.length === 1) { const v = K[0].slice(1); return () => v.slice(); }
  const at = (k, d) => [k[0] + d, ...k.slice(1)], n = K.length;
  return curve(loop ? [at(K[n - 1], -1), ...K, at(K[0], 1), at(K[1], 1)] : [at(K[0], -1), ...K, at(K[n - 1], 1)]);
}

// ───────────────────────── skeleton ─────────────────────────
const SKIRT = [['coatL', 0], ['coatFL', 1], ['coatFR', 2], ['coatR', 3], ['coatBR', 4], ['coatBL', 5]];
// The eye centre, in head units (metres on a head with the chin at 0 and the skull top at .2355).
const EYE = [.0315, .1172], EYE_R = .0150; // how deep it lies is each character's own: D.eyeZ
// The hands are the city's shared ones (anatomy.js); the finger bones F0..F3 and T lie exactly in their joints. All of it before scaling, on a hanging left hand.
const FINGERS = HAND.names.map((n) => ({ at: HAND.digit[n].at, dir: [0, -Math.cos(HAND.digit[n].splay), Math.sin(HAND.digit[n].splay)], len: HAND.digit[n].L, joints: [0, .475, .745], soft: [.0100, .0070, .0058] }));
const THUMB = { at: HAND.thumb.at, dir: HAND.thumb.d, len: HAND.thumb.L, joints: [0, .40, .68], soft: [.0120, .0095, .0075] };
const OPEN = { f: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], t: { fold: 0, c: [0, 0] } }; // modelled dead straight: every bend belongs to the bones

function skeleton(D) {
  const hs = D.headS, H = (x, y, z) => [x * hs, D.headY + y * hs, D.headZ + z * hs];
  const B = [
    { name: 'root', parent: null, pos: [0, D.rootY, 0] }, { name: 'spine', parent: 'root', pos: [0, D.spineY, -.012] }, { name: 'chest', parent: 'spine', pos: [0, D.chestY, -.018] },
    { name: 'neck', parent: 'chest', pos: [0, D.neckY, D.neckZ] }, { name: 'head', parent: 'neck', pos: H(0, .030, -.020) },
    { name: 'jaw', parent: 'head', pos: H(0, .092, -.004) }, { name: 'beard', parent: 'jaw', pos: H(0, .010, .058) }, { name: 'hair', parent: 'head', pos: H(0, .105, -.060) },
    { name: 'hood', parent: 'chest', pos: [0, D.neckY + .02, D.neckZ - .06] }, { name: 'scarf', parent: 'chest', pos: [.03, D.neckY - .075, .095] },
  ];
  for (const [p, s] of [['l', 1], ['r', -1]]) {
    const m = (v) => [v[0] * s, v[1], v[2]], eye = H(s * EYE[0], EYE[1], D.eyeZ);
    B.push({ name: p + 'Brow', parent: 'head', pos: H(s * .030, .137, .070) }, { name: p + 'Eye', parent: 'head', pos: eye }, { name: p + 'Lid', parent: 'head', pos: eye }, { name: p + 'Low', parent: 'head', pos: eye });
    B.push({ name: p + 'UpperArm', parent: 'chest', pos: m(D.shoulder) }, { name: p + 'ForeArm', parent: p + 'UpperArm', pos: m(D.elbow) }, { name: p + 'Hand', parent: p + 'ForeArm', pos: m(D.wrist) });
    const W = (v) => m(add(D.wrist, v, D.handScale));
    FINGERS.forEach((f, i) => f.joints.forEach((q, j) => B.push({ name: `${p}F${i}${j}`, parent: j ? `${p}F${i}${j - 1}` : p + 'Hand', pos: W(add(f.at, f.dir, f.len * q)) })));
    THUMB.joints.forEach((q, j) => B.push({ name: `${p}T${j}`, parent: j ? `${p}T${j - 1}` : p + 'Hand', pos: W(add(THUMB.at, THUMB.dir, THUMB.len * q)) }));
    B.push({ name: p + 'Thigh', parent: 'root', pos: [s * D.hipX, D.hipY, 0] }, { name: p + 'Shin', parent: p + 'Thigh', pos: [s * D.hipX, D.kneeY, 0] }, { name: p + 'Foot', parent: p + 'Shin', pos: [s * D.hipX, D.ankleY, 0] }, { name: p + 'Toe', parent: p + 'Foot', pos: [s * D.hipX, .014, D.ball] });
  }
  for (const [name, i] of SKIRT) B.push({ name, parent: 'root', pos: D.coat(i * PI / 3, D.hipY) });
  for (const [S, s] of [['L', 1], ['R', -1]]) B.push({ name: 'bag' + S, parent: 'coat' + S, pos: [s * D.bagX, D.bagY, -.13] });
  return B;
}
/** Everything the solver needs to know once per character. */
function ready(D) {
  D.bones = skeleton(D); D.pos = Object.fromEntries(D.bones.map((b) => [b.name, b.pos])); return D;
}

// ───────────────────────── the solver ─────────────────────────
// Signs: hanging limbs go forward with -x; knees bend with +x; faces turn left with +y, down with +x, and tilt to their right with +z.
const euler = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
const angles = (q) => { const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); return [e.x, e.y, e.z]; };
const vec = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const herm = (a, b, ta, tb, s) => { const s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * ta + (3 * s2 - 2 * s3) * b + (s3 - s2) * tb; };

/** Pelvis, then both legs, so the feet land exactly where asked. */
function plant(P, D, R, feet) {
  const A = D.hipY - D.kneeY, B = D.kneeY - D.ankleY, up = R.y - D.hipY, q = euler(R.rx, R.ry, R.rz), qi = q.clone().invert(), out = [];
  P.move('root', R.x, up, R.z); P.rot('root', R.rx, R.ry, R.rz);
  feet.forEach((f, i) => {
    const s = i ? -1 : 1, p = i ? 'r' : 'l';
    const hip = new THREE.Vector3(s * D.hipX, D.hipY - D.rootY, 0).applyQuaternion(q).add(new THREE.Vector3(R.x, D.rootY + up, R.z));
    const d = new THREE.Vector3(f.x, f.y, f.z).sub(hip).applyQuaternion(qi), L = clamp(d.length(), .3, (A + B) * .9985);
    const k = PI - Math.acos(clamp((A * A + B * B - L * L) / (2 * A * B), -1, 1)), vy = -A - B * Math.cos(k), vz = -B * Math.sin(k);
    d.setLength(L);
    const r = Math.asin(clamp(d.x / -vy, -.6, .6)); let t = Math.atan2(d.z, d.y) - Math.atan2(vz, vy * Math.cos(r)); t = Math.atan2(Math.sin(t), Math.cos(t));
    P.rot(p + 'Thigh', t, 0, r); P.rot(p + 'Shin', k, 0, 0);
    const leg = q.clone().multiply(euler(t, 0, r)).multiply(euler(k, 0, 0)), e = angles(leg.invert().multiply(euler(f.pitch, f.yaw, 0)));
    P.rot(p + 'Foot', e[0], e[1], e[2]); P.rot(p + 'Toe', -f.toe, 0, 0);
    out.push({ t, k });
  });
  skirt(P, D, out, R); return q;
}
function coatDepth(D) {
  if (D.depth) return D.depth;
  const F = frontOf(D.coat), K = backOf(D.coat), n = 40, y0 = D.hem - .10, y1 = D.hipY + .02;
  const table = (surf, u) => { const T = Array.from({ length: n + 1 }, (_, i) => surf(u, lerp(y0, y1, i / n))[2]); return (y) => { const q = clamp((y - y0) / (y1 - y0)) * n, i = Math.min(n - 1, Math.floor(q)); return lerp(T[i], T[i + 1], q - i); }; };
  D.depth = { FL: table(F, D.hipX), FR: table(F, -D.hipX), BL: table(K, -D.hipX), BR: table(K, D.hipX) }; return D.depth;
}
/** The coat hangs until a leg reaches it, then rides on that leg. */
function skirt(P, D, legs, R) {
  const A = D.hipY - D.kneeY, B = D.kneeY - D.ankleY, Z = coatDepth(D);
  legs.forEach(({ t, k }, i) => {
    const s = i ? -1 : 1, S = i ? 'R' : 'L', ky = Math.max(.06, A * Math.cos(t)), kz = -A * Math.sin(t), c = Math.max(.3, Math.cos(t + k)), u = clamp((D.hipY - D.hem - ky) / (B * c));
    let f = .012, h = .018;
    for (const [y, z, r] of [[ky, kz, D.legR], [ky + u * B * c, kz - u * B * Math.sin(t + k), D.calfR]]) {
      f = smax(f, Math.asin(clamp((z + r - Z['F' + S](D.hipY - y)) / y, -.8, .88)));
      h = smax(h, Math.asin(clamp((-z + r + Z['B' + S](D.hipY - y)) / y, -.8, .8)));
    }
    const level = -R.rz * .8;
    P.rot('coatF' + S, -f, 0, level); P.rot('coatB' + S, h, 0, level); P.rot('coat' + S, (h - f) * .5, 0, level + s * .02);
  });
}
/** Lowers the hips just enough that neither leg has to overstretch. */
function room(D, R, feet) {
  const r = (D.hipY - D.ankleY) * .9965; let y = R.y;
  feet.forEach((f, i) => { const s = i ? -1 : 1, dx = f.x - R.x - s * D.hipX, dz = f.z - R.z + s * D.hipX * Math.sin(R.ry); y = -smax(-y, -(f.y + Math.sqrt(Math.max(.12, r * r - dx * dx - dz * dz)) - s * D.hipX * Math.sin(R.rz)), .006); });
  R.y = y; return R;
}

/**
 * One arm. a = 21 numbers: wrist (outward, height, forward), elbow direction, finger direction, palm direction, chest (1 = rides on the chest, 0 = fixed in the street),
 * then the hand: index, middle, ring, little curl, thumb in, thumb across, thumb bend, spread. Half of any wrist twist is carried by the forearm.
 */
function arm(P, D, s, a, chest, shrug) {
  const p = s > 0 ? 'l' : 'r', out = (x, y, z) => new THREE.Vector3(x * s, y, z), S = vec(D.shoulder), E = vec(D.elbow), H = vec(D.wrist); for (const v of [S, E, H]) v.x *= s;
  const u0 = E.clone().sub(S), f0 = H.clone().sub(E), A = u0.length(), B = f0.length(), c = clamp(a[12]), turn = new THREE.Quaternion().slerp(chest.qi, 1 - c);
  const X = out(a[0], a[1], a[2]), to = X.clone().applyMatrix4(chest.inv).lerp(X, c).sub(S);
  const far = ss(.80, 1.08, to.length() / (A + B)), lift = [0, shrug + .030 * ss(-.05, .30, to.y), .055 * far * clamp(to.z / .4)];
  P.move(p + 'UpperArm', lift[0], lift[1], lift[2]); to.sub(vec(lift));
  const d = clamp(to.length(), Math.abs(A - B) + .10, (A + B) * .985), dir = to.normalize(), q = clamp((A * A + d * d - B * B) / (2 * A * d), -1, 1);
  const n = out(a[3], a[4], a[5]).normalize(); n.addScaledVector(dir, -n.dot(dir)).normalize();
  const up = dir.clone().multiplyScalar(A * q).addScaledVector(n, A * Math.sqrt(1 - q * q)), fore = dir.clone().multiplyScalar(d).sub(up);
  const qU = new THREE.Quaternion().setFromUnitVectors(u0.normalize(), up.normalize()), axis = f0.normalize(), qF = new THREE.Quaternion().setFromUnitVectors(axis, fore.normalize().applyQuaternion(qU.clone().invert()));
  const f = out(a[6], a[7], a[8]).applyQuaternion(turn).normalize(), m = out(a[9], a[10], a[11]).applyQuaternion(turn); m.addScaledVector(f, -m.dot(f)).normalize();
  const frame = (i, j) => new THREE.Matrix4().makeBasis(i, j, new THREE.Vector3().crossVectors(i, j)), rest = frame(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-s, 0, 0)).transpose();
  const qH = new THREE.Quaternion().setFromRotationMatrix(frame(f, m).multiply(rest)).premultiply(qU.clone().multiply(qF).invert());
  if (qH.w < 0) qH.set(-qH.x, -qH.y, -qH.z, -qH.w);
  const tw = qH.x * axis.x + qH.y * axis.y + qH.z * axis.z, half = Math.atan2(tw, qH.w), T = new THREE.Quaternion().setFromAxisAngle(axis, half); // half the twist angle: atan2 already gives half
  qF.multiply(T); qH.premultiply(T.invert());
  for (const [name, r] of [['UpperArm', qU], ['ForeArm', qF], ['Hand', qH]]) { const e = angles(r); P.rot(p + name, e[0], e[1], e[2]); }
  for (let i = 0; i < 4; i++) {
    const k = a[13 + i], b = Math.max(0, k); P.rot(`${p}F${i}0`, -a[20] * [1, .25, -.45, -1.15][i], 0, -s * k * 1.30);
    P.rot(`${p}F${i}1`, 0, 0, -s * (b * 1.55 + .05)); P.rot(`${p}F${i}2`, 0, 0, -s * (b * .95 + .04));
  }
  P.rot(p + 'T0', a[17], -s * a[18], 0); P.rot(p + 'T1', a[19] * .60, -s * a[19] * .40, -s * a[19] * .28); P.rot(p + 'T2', a[19] * .80, -s * a[19] * .46, -s * a[19] * .34); // the thumb's joints turn about its own nail, not about the arm
}

/**
 * Writes one pose. S = { hip [x, height, z, rx, ry, rz], feet, tor [lean, twist, side, curl], look [down, left, tilt] in the street, eye [down, left],
 * face [jaw, brow up, brow angry, lids shut, squint], L, R (arms), shrug [l, r], breath -1..1, free }.
 */
function solve(P, D, S) {
  const h = S.hip, [lean, twist, side, curl] = S.tor, b = S.breath * D.breath, R = { x: h[0], y: D.ankleY + (D.hipY - D.ankleY) * .988 + h[1], z: h[2], rx: h[3], ry: h[4], rz: h[5] };
  if (!S.free) room(D, R, S.feet);
  const q = plant(P, D, R, S.feet), sp = [lean * .55, twist * .42, side * .5], ch = [lean * .45 + curl - .014 * b, twist * .58, side * .5], bp = D.pos;
  P.rot('spine', sp[0], sp[1], sp[2]); P.rot('chest', ch[0], ch[1], ch[2]); P.move('chest', 0, .0035 * b, .002 * b);
  // Where the chest really is, so that hands can be placed in the street.
  const one = new THREE.Vector3(1, 1, 1), link = (o, k, m, e) => new THREE.Matrix4().compose(vec(sub(bp[k], bp[o])).add(vec(m)), euler(e[0], e[1], e[2]), one);
  const M = new THREE.Matrix4().compose(new THREE.Vector3(R.x, D.rootY + R.y - D.hipY, R.z), q, one).multiply(link('root', 'spine', [0, 0, 0], sp)).multiply(link('spine', 'chest', [0, .0035 * b, .002 * b], ch));
  const qc = new THREE.Quaternion().setFromRotationMatrix(M), chest = { inv: M.clone().multiply(new THREE.Matrix4().makeTranslation(-bp.chest[0], -bp.chest[1], -bp.chest[2])).invert(), qi: qc.clone().invert() };
  // The head goes where the attention is, whatever the body does; it never turns further than a neck can.
  const rel = chest.qi.clone().multiply(euler(S.look[0], S.look[1], S.look[2])); if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
  const ang = 2 * Math.acos(clamp(rel.w, -1, 1)); if (ang > 1.30) rel.copy(new THREE.Quaternion().slerp(rel, 1.30 / ang));
  const nk = new THREE.Quaternion().slerp(rel, .42), hd = nk.clone().invert().multiply(rel), n = angles(nk), e = angles(hd);
  P.rot('neck', n[0], n[1], n[2]); P.rot('head', e[0], e[1], e[2]);
  arm(P, D, 1, S.L, chest, S.shrug[0] + .004 * b); arm(P, D, -1, S.R, chest, S.shrug[1] + .004 * b);
  const [jaw, raise, angry, shut, squint] = S.face, ex = clamp(S.eye[0], -.38, .38), ey = clamp(S.eye[1], -.58, .58);
  P.rot('jaw', jaw * .34, 0, 0); P.move('jaw', 0, 0, jaw * .003);
  for (const [p, s] of [['l', 1], ['r', -1]]) {
    P.move(p + 'Brow', -s * .0016 * angry, .0065 * raise - .0030 * angry, 0); P.rot(p + 'Brow', 0, 0, s * (.24 * angry - .10 * Math.max(0, raise)));
    P.rot(p + 'Eye', ex, ey, 0); P.rot(p + 'Lid', clamp(ex * .55 + .17 * angry - .12 * Math.max(0, raise) + D.lid, -.12, .76) * (1 - shut) + .77 * shut, 0, 0); P.rot(p + 'Low', clamp(ex * .3 - .16 * squint, -.24, .15) - .05 * shut, 0, 0);
  }
  return { x: R.x, z: R.z, root: [R.rx, R.rz], chest: [R.rx + lean + curl, R.rz + side], head: [S.look[0], S.look[2]] };
}

// ───────────────────────── loose things: cloth, bags, beard, hair ─────────────────────────
// Each is a small damped pendulum, run once over the finished clip, so it always answers late and settles by itself.
// of = what carries it, h = how much it wants to hang straight down, w = speed, z = damping, a = pull of acceleration, x / r = limits so it never enters the body.
const LOOSE = {
  beard: { of: 'head', at: .35, h: .30, w: 11, z: .34, a: .010, x: [-.42, .05], r: .22 }, hair: { of: 'head', at: .40, h: .35, w: 9, z: .28, a: .014, x: [-.10, .40], r: .24 },
  hood: { of: 'chest', at: .45, h: .10, w: 9, z: .34, a: .010, x: [-.05, .26], r: .12 }, scarf: { of: 'chest', at: .40, h: .80, w: 7.5, z: .22, a: .016, x: [-.85, .03], r: .34 },
  bagL: { of: 'root', at: 0, h: .85, w: 7, z: .15, a: .020, x: [-.55, .55], r: .30, s: 1 }, bagR: { of: 'root', at: 0, h: .85, w: 7.8, z: .13, a: .020, x: [-.55, .55], r: .30, s: -1 },
  skirt: { of: 'root', at: 0, h: .0, w: 8, z: .30, a: .013, x: [-.30, .30], r: .13 },
};
function settle(sig, dt, once, home) {
  const n = sig.length, out = {}, at = (i) => sig[once ? clamp(i, 0, n - 1) : (i + n) % n];
  for (const [name, L] of Object.entries(LOOSE)) {
    const th = (i) => at(i)[L.of], pz = (i) => at(i).z + L.at * Math.sin(th(i)[0]), px = (i) => at(i).x - L.at * Math.sin(th(i)[1]), r = [];
    let fx = (1 - L.h) * th(0)[0], fz = (1 - L.h) * th(0)[1], vx = 0, vz = 0;
    for (let c = 0; c < (once ? 1 : 3); c++) for (let i = 0; i < n; i++) {
      const az = clamp((pz(i + 1) - 2 * pz(i) + pz(i - 1)) / (dt * dt), -14, 14), ax = clamp((px(i + 1) - 2 * px(i) + px(i - 1)) / (dt * dt), -14, 14), T = th(i), h = dt / 4;
      const k = !once ? (home ? ss(0, .10, i / n) * ss(1, .90, i / n) : 1) : ss(1, .86, i / (n - 1)); // rest again where the next clip begins
      r[i] = [clamp(lerp(-L.h * T[0], fx - T[0], k), L.x[0], L.x[1]), clamp(lerp(-L.h * T[1], fz - T[1], k), L.s > 0 ? -.05 : -L.r, L.s < 0 ? .05 : L.r)];
      for (let j = 0; j < 4; j++) {
        vx += (L.w * L.w * ((1 - L.h) * T[0] + az * L.a - fx) - 2 * L.z * L.w * vx) * h; vz += (L.w * L.w * ((1 - L.h) * T[1] - ax * L.a - fz) - 2 * L.z * L.w * vz) * h; fx += vx * h; fz += vz * h;
      }
    }
    out[name] = r;
  }
  return out;
}
/** Performs the clip once, remembers it, adds the loose things, and hands out frames. */
function finish(perform, { frames, dur, once = false, home = false, ...rest }) {
  let film = null;
  const shoot = () => {
    const sig = []; film = [];
    for (let f = 0; f < frames; f++) { const rec = []; film.push(rec); sig.push(perform(once ? f / (frames - 1) : f / frames, { rot: (n, x = 0, y = 0, z = 0) => rec.push([0, n, x, y, z]), move: (n, x = 0, y = 0, z = 0) => rec.push([1, n, x, y, z]) })); }
    const L = settle(sig, Math.min(.06, dur / (once ? frames - 1 : frames)), once, home);
    film.forEach((rec, f) => {
      for (const n of ['beard', 'hair', 'hood', 'scarf', 'bagL', 'bagR']) rec.push([0, n, L[n][f][0], 0, L[n][f][1]]);
      const [x, z] = L.skirt[f]; // cloth can only swing away from the legs
      for (const [S, s] of [['L', 1], ['R', -1]]) { rec.push([0, 'coatF' + S, Math.min(0, x), 0, z * .5]); rec.push([0, 'coatB' + S, Math.max(0, x), 0, z * .5]); rec.push([0, 'coat' + S, x * .5, 0, s > 0 ? Math.max(0, z) : Math.min(0, z)]); }
    });
  };
  return { frames, dur, ...(once ? { once: true } : {}), ...rest, pose(ph, P) {
    if (!film) shoot(); const f = clamp(Math.round(ph * (once ? frames - 1 : frames)), 0, frames - 1);
    for (const [k, n, x, y, z] of film[f]) if (k) P.move(n, x, y, z); else P.rot(n, x, y, z);
    if (f === frames - 1) film = null; // baked from the first frame to the last, once: nobody needs the film after that
  } };
}
const other = (n) => (/^[lr][A-Z]/.test(n) ? (n[0] === 'l' ? 'r' : 'l') + n.slice(1) : /^(coat|bag)/.test(n) ? n.slice(0, -1) + (n.endsWith('L') ? 'R' : 'L') : n);
const flip = (v) => ({ l: 'r', r: 'l', L: 'R', R: 'L' })[v] || v;
/** The same performance with left and right exchanged; `more` overrides what does not mirror (an `ends`, for instance). */
const mirror = (c, more) => ({ ...c, ...(c.touch ? { touch: flip(c.touch) } : {}), ...(c.travel ? { travel: (p) => -c.travel(p) } : {}), ...(c.hand && c.hand.side ? { hand: { ...c.hand, side: flip(c.hand.side) } } : {}), ...more, pose: (ph, P) => c.pose(ph, { rot: (n, x = 0, y = 0, z = 0) => P.rot(other(n), x, -y, -z), move: (n, x = 0, y = 0, z = 0) => P.move(other(n), -x, y, z) }) });

// ───────────────────────── performing ─────────────────────────
// Hand shapes: index, middle, ring, little (0 straight, 1 closed), thumb in, thumb across, thumb bend, spread.
const SHAPE = {
  relax: [.24, .32, .39, .44, .10, .15, .22, .03], flat: [.03, .01, .03, .06, -.12, -.10, .02, .07], spread: [-.04, -.03, -.04, -.04, -.42, -.10, 0, .22], fist: [1, 1, 1, 1, .52, .75, .80, 0],
  point: [.02, 1, 1, 1, .50, .72, .70, 0], claw: [.34, .38, .38, .34, -.24, .10, .42, .20], cup: [.24, .27, .30, .33, .04, .20, .24, .02], pinch: [.50, .54, .72, .82, .30, .62, .30, 0], grab: [.72, .72, .74, .78, .28, .60, .50, .03],
  two: [.02, .02, 1, 1, .50, .72, .70, .10], three: [.02, .02, .02, 1, .40, .72, .70, .12], loose: [.50, .58, .64, .70, .15, .30, .40, .02],
};
/** Arm key [t, place, shape?, [dx, dy, dz]?] -> 21 numbers. A place is { p, e, f, n, c, h }. */
function armKey(D, [t, place, shape, off]) {
  const A = D.arms[place]; if (!A) throw new Error(`unknown arm place ${place}`); const o = off || [0, 0, 0];
  return [t, A.p[0] + o[0], A.p[1] + o[1], A.p[2] + o[2], ...A.e, ...unit(A.f), ...unit(A.n), A.c, ...SHAPE[shape || A.h]];
}
const pivot = (D, p, z) => { const c = Math.cos(p), s = Math.sin(p); return [D.ankleY * c + z * s, D.ankleY * s - z * c + z]; }; // turn about the ground point z ahead of the ankle
/** A foot that stays where it is put until a step [foot, t0, t1, x, z, yaw, lift] moves it. */
function footAt(D, base, steps, ph, heel) {
  let [x, z, yaw] = base, y = 0, pitch = 0;
  for (const [, t0, t1, X, Z, W, lift] of steps) {
    if (ph >= t1) { x = X; z = Z; yaw = W; continue; } if (ph <= t0) break;
    const s = (ph - t0) / (t1 - t0), k = ss(.06, .94, s), w = Math.min(1, .35 + Math.hypot(X - x, Z - z) / .30), dir = Z >= z - .02 ? 1 : -.6;
    pitch = Math.sin(PI * s) ** .7 * w * (.62 * bell(s - .22, .24) - .26 * dir * bell(s - .84, .16)); y = lift * Math.sin(PI * s) ** 2 + (pitch > 0 ? D.ball * Math.sin(pitch) : D.heel * Math.sin(pitch));
    x = lerp(x, X, k); z = lerp(z, Z, k); yaw = lerp(yaw, W, k); break;
  }
  if (heel > .001 && !y) { const a = pivot(D, heel, D.ball); return { x: x + Math.sin(yaw) * a[1], y: a[0], z: z + Math.cos(yaw) * a[1], pitch: heel, yaw, toe: heel }; }
  return { x, y: D.ankleY + y, z, pitch, yaw, toe: Math.max(0, pitch) * .5 };
}

/** One foot leaving the ground at t0 and landing at t1, speeds matched at both ends (as in people.js). */
function step(A, B, t0, t1, lift) {
  const e = 1e-4, w = t1 - t0, a = A(t0), a0 = A(t0 - e), b = B(t1), b0 = B(t1 + e), va = a.map((v, i) => (v - a0[i]) / e * w), vb = b.map((v, i) => (b0[i] - v) / e * w); va[2] = Math.min(va[2], 1.3); vb[2] *= .22;
  return (t) => {
    if (t <= t0) { const q = A(t); return [q[0], q[1], q[2], Math.max(0, q[2])]; }
    const s = (t - t0) / w; return [herm(a[0], b[0], va[0], vb[0], s) + lift * Math.sin(PI * s) ** 2, herm(a[1], b[1], va[1], vb[1], s), herm(a[2], b[2], va[2], vb[2], s), Math.max(0, a[2]) * (1 - ss(0, .75, s))];
  };
}
const osc = (w, k = .24) => Math.sin(w + k * Math.sin(2 * w));
/** Legs and hips of a walk as functions of phase: 0 = left heel lands, .5 = right. */
function gait(D, G) {
  const L = D.hipY - D.ankleY, PK = .28, reach = G.reach || G.stride * .267;
  const stance = (u) => { const z = reach - G.stride * u, p = u < G.flat ? -G.strike * (1 - u / G.flat) ** 2 : u > G.rise ? G.push * ((u - G.rise) / (G.off - G.rise)) ** 2 : 0, a = pivot(D, p, p < 0 ? D.heel : D.ball); return [a[0], z + a[1], p]; };
  const cycle = step(stance, (u) => stance(u - 1), G.off, 1, G.lift), wave = (ph) => { const a = 2 * TAU * (ph - PK); return Math.cos(a + G.float * Math.sin(a)); };
  const c = stance(0), m = stance(PK), low = c[0] + Math.sqrt(Math.max(.1, (L * .995) ** 2 - (c[1] - D.hipX * Math.sin(G.yaw)) ** 2)), high = m[0] + Math.sqrt((L * G.knee) ** 2 - m[1] ** 2), amp = Math.max(.006, (high - low) / (1 - wave(0))), base = high - amp - (G.crouch || 0), y0 = D.ankleY + L * .988;
  return {
    feet: (ph) => [ph, ph + .5].map((u, i) => { const f = cycle(u - Math.floor(u)), s = i ? -1 : 1, limp = i ? 1 : 1 - (G.limp || 0); return { x: s * G.track, y: D.ankleY + (f[0] - D.ankleY) * limp, z: f[1], pitch: f[2] * limp, toe: f[3] * limp, yaw: s * G.toeOut + (G.skew || 0) }; }),
    hips: (w) => [G.shift * osc(w - .12), base + amp * wave(w / TAU) - y0 - .014 * (G.limp || 0) * (1 + Math.cos(w - .5)), .007 * Math.sin(2 * w), G.lean * .4 + .010 * Math.sin(2 * w - .5), -G.yaw * Math.cos(w), G.roll * osc(w - .15, .16)],
  };
}

/**
 * A clip from a script. Tracks are lists of keys [t, values...]; a bare [t] is the character's own standing pose. Missing tracks stand still.
 * once: begins and ends standing unless `ends` names another clip. home: a loop that starts in the standing pose. G: gait on which the performance is laid (then `tor` is added to the walk).
 * as: the clip this one is another take of. warp (-.6..+.6): hurries through one half and lingers in the other; amp: how much the body and the head make of it. touch: contact is meant.
 */
function act(D, C) {
  const Q = D.stand, G = C.G, n = C.cycles || 1, dur = G ? G.dur * n : C.dur, loop = !C.once, dir = C.back ? -1 : 1;
  const frames = C.still ? 4 : Math.max(16, Math.round(dur * (C.fps || 24)) + (loop ? 0 : 1)), T = {};
  const base = { hip: G ? [0, 0, 0, 0, 0, 0] : Q.hip, tor: G ? [0, 0, 0, 0] : Q.tor, look: G ? [G.gaze, 0, G.tilt || 0] : Q.look, eye: [0, 0], face: Q.face, shrug: G ? [G.hunch || 0, G.hunch || 0] : Q.shrug, heel: [0, 0] };
  for (const k in base) T[k] = track((C[k] || [[0]]).map((r) => (r.length > 1 ? r : [r[0], ...base[k]])), loop);
  for (const k of ['L', 'R']) T[k] = C[k] || !G ? track((C[k] || [[0, 'hang']]).map((r) => armKey(D, r)), loop) : null;
  const steps = [0, 1].map((f) => (C.steps || []).filter((s) => s[0] === f)), feet0 = C.feet || Q.feet, g = G && gait(D, G);
  const breaths = Math.max(1, Math.round(dur / D.breathe)), lead = .11 / dur, blinks = C.blink || Array.from({ length: Math.floor(dur / D.blink + .4) }, (_, i) => (i + .52) * D.blink / dur).filter((t) => t < .94), bw = .075 / dur;
  const bend = (ph) => (C.warp ? ph + C.warp * Math.sin(TAU * ph) / TAU : ph), amp = C.amp || 1;
  const perform = (real, P) => {
    const ph = G ? real : bend(real), S = { breath: Math.sin(TAU * breaths * real), free: C.free }; for (const k in T) if (T[k]) S[k] = T[k](G ? bend(ph) : ph);
    const nx = G ? bend(ph) : ph, next = T.look(loop ? (nx + lead) % 1 : Math.min(1, nx + lead)); // the eyes are already where the head is going
    S.eye[0] += (next[0] - S.look[0]) * 1.1; S.eye[1] += (next[1] - S.look[1]) * 1.1;
    if (amp !== 1) for (const k of ['tor', 'look']) S[k] = S[k].map((v, i) => base[k][i] + (v - base[k][i]) * amp);
    for (const t of blinks) S.face[3] = Math.max(S.face[3], bell(ph - t, bw));
    let w = 0;
    if (G) {
      const q = ph * n * dir; w = TAU * q; S.feet = g.feet(q); S.hip = g.hips(w).map((v, i) => v + (C.hip ? S.hip[i] : 0));
      const roll = G.roll * osc(w - .27, .16), sling = (G.sling || 0) * osc(w - .40, .16);
      S.tor[0] += G.lean * .6 + (G.nod || .012) * Math.cos(2 * w - .8); S.tor[1] += (G.yaw + G.chest) * Math.cos(w - .24); S.tor[2] += -roll * 1.12 - sling; S.tor[3] += G.curl + (G.nod || .012) * .5 * Math.cos(2 * w - 1.1);
      S.look[0] -= (G.nod || .012) * .5 * Math.cos(2 * w - 1.7); S.look[1] -= G.chest * .18 * Math.cos(w - .7); S.look[2] -= sling * .4;
      const settleDown = (x) => { x -= Math.floor(x); return ss(0, .22, x) * ss(.88, .25, x); }, drop = (G.drop || 0) * settleDown(w / PI - .04); S.shrug[0] -= drop; S.shrug[1] -= drop;
      for (const [k, s, u] of [['L', 1, w], ['R', -1, w + PI]]) if (!S[k]) { // loose arm: elbow and wrist drag behind the shoulder
        const a = armKey(D, [0, G.hold || 'hang', G.hand]).slice(1), K = 1 + s * (G.asym || 0), sh = D.shoulder, sw = (l) => { const x = u - l; return Math.cos(x + .15 * Math.sin(x)); }, t = G.arm * K * sw(.14) - .05, bend = 1 - (G.bend || .06) * (1 - .55 * sw(.66));
        const y = (a[1] - sh[1]) * bend, z = (a[2] - sh[2]) * bend; a[0] += .010 * sw(.6); a[1] = sh[1] + y * Math.cos(t) - z * Math.sin(t); a[2] = sh[2] + y * Math.sin(t) + z * Math.cos(t);
        const v = t * 1.15 - (G.bend || .06) * 2.2 * (1 - .5 * sw(.75)) + .10 * Math.sin(u - .55), fy = a[7], fz = a[8]; a[7] = fy * Math.cos(v) - fz * Math.sin(v); a[8] = fy * Math.sin(v) + fz * Math.cos(v); S[k] = a;
      }
    } else S.feet = [0, 1].map((f) => footAt(D, feet0[f], steps[f], ph, S.heel[f]));
    if (D.tic && !C.calm) D.tic(ph, S, dur);
    if (C.mod) C.mod(ph, S, w);
    return solve(P, D, S);
  };
  const extra = {}; for (const k of ['ends', 'hit', 'hand', 'touch', 'travel', 'wall', 'side', 'as', 'slide', 'turn']) if (C[k] !== undefined) extra[k] = C[k];
  return finish(perform, { frames, dur, once: !!C.once, home: !!C.home, ...(G ? { stride: G.stride * n * dir } : {}), ...extra });
}
/** Little steps that never skate. slide = metres to his left per loop, turn = radians to his left per loop: the body is carried on evenly, each foot stands still until it is its turn. */
function shuffle(D, C) {
  const F = C.feet || D.stand.feet, dx = C.slide || 0, dq = C.turn || 0, lift = C.lift || .035, own = C.mod;
  return act(D, { ...C, feet: F, mod(ph, S, w) {
    S.feet.forEach((f, i) => {
      const a = i ? .53 : .05, s = clamp((ph - a) / .40), k = ss(.04, .96, s) - ph, q = dq * k, c = Math.cos(q), n = Math.sin(q), [x, z, yaw] = F[i], up = Math.sin(PI * s) ** 2;
      f.x = x * c + z * n + dx * k; f.z = -x * n + z * c; f.yaw = yaw + q; f.pitch = .16 * up; f.toe = .08 * up; f.y = D.ankleY + lift * up + D.ball * Math.sin(f.pitch);
    });
    S.hip[0] += -.020 * Math.sin(TAU * (ph - .02)) * (dx < 0 ? -1 : 1); S.hip[1] -= .010 * (1 - Math.cos(2 * TAU * ph)) / 2 + .006; if (own) own(ph, S, w);
  } });
}
/** Helpers for the scripts: a hill between two moments, and one finger wave. */
const hill = (ph, a, b, c, d) => ss(a, b, ph) * ss(d, c, ph);
const ripple = (a, ph, turns, k) => { for (let i = 0; i < 4; i++) a[13 + i] += k * (.5 - .5 * Math.cos(TAU * turns * ph - i * .55)); };

// ───────────────────────── sculpting tools (as in people.js) ─────────────────────────
// A form is (angle, height) => point; angle 0 is their left, 90 degrees the front. A surf is (u, v) => point on its front or back.
const frontOf = (form) => (u, v) => { let lo = 0, hi = PI; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (form(m, v)[0] > u) lo = m; else hi = m; } return form((lo + hi) / 2, v); };
const backOf = (form) => (u, v) => { let lo = PI, hi = TAU; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (form(m, v)[0] < -u) lo = m; else hi = m; } return form((lo + hi) / 2, v); };
const E = .003;
const normalAt = (surf, u, v) => unit(cross(sub(surf(u + E, v), surf(u - E, v)), sub(surf(u, v + E), surf(u, v - E))));
const onSurf = (surf, u, v, o) => add(surf(u, v), normalAt(surf, u, v), o);
function emit(b, V, T) {
  const N = V.map(() => [0, 0, 0]);
  for (const t of T) { const m = cross(sub(V[t[1]], V[t[0]]), sub(V[t[2]], V[t[0]])); for (const i of t) { N[i][0] += m[0]; N[i][1] += m[1]; N[i][2] += m[2]; } }
  const id = V.map((p, i) => { const n = unit(N[i]); return b.vert(p[0], p[1], p[2], n[0], n[1], n[2]); });
  for (const t of T) b.tri(id[t[0]], id[t[1]], id[t[2]]);
}
const densify = (poly, d) => { const o = []; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], k = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / d)); for (let j = 0; j < k; j++) o.push([lerp(p[0], q[0], j / k), lerp(p[1], q[1], j / k)]); }); return o; };
let distant = false; // while the far model is being built
/** A piece of cloth laid on a surf: outline [[u,v],...], real edge thickness, small bevel, optional swell. */
function patch(b, surf, poly, { off = .004, th = .006, bevel = .002, inner = [], puff = 0, c = null } = {}) {
  if (distant) { bevel = 0; inner = []; }
  let A = 0; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; A += p[0] * q[1] - q[0] * p[1]; }); if (A < 0) poly = poly.slice().reverse();
  const n = poly.length; c = c || [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
  const loop = (k, o) => poly.map(([u, v]) => { const f = typeof k === 'function' ? k(u, v) : k; return onSurf(surf, c[0] + (u - c[0]) * f, c[1] + (v - c[1]) * f, o); });
  const R = [loop(1, off - th), loop(1, off - bevel * .6)];
  if (bevel > 0) R.push(loop((u, v) => 1 - Math.min(.35, bevel / (Math.hypot(u - c[0], v - c[1]) || 1)), off));
  for (const k of inner) R.push(loop(k, off + puff * (1 - k * k)));
  const V = R.flat(), T = []; V.push(onSurf(surf, c[0], c[1], off + puff));
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < n; j++) { const k = (j + 1) % n, a = i * n; T.push([a + j, a + k, a + n + k], [a + j, a + n + k, a + n + j]); }
  const a = (R.length - 1) * n; for (let j = 0; j < n; j++) T.push([a + j, a + (j + 1) % n, V.length - 1]);
  emit(b, V, T);
}
const strip = (b, surf, vs, section) => b.loft(vs.map((v) => section(v).map(([u, o]) => onSurf(surf, u, v, o))));
const taper = (a) => (t) => a[Math.round(t * (a.length - 1))];
const thin = (a) => a.filter((_, i) => i % 2 === 0 || i === a.length - 1);
/** A turned square of cloth sewn on: centre, size, angle. */
const square = (u, v, w, h, r = 0) => [[-1, -1], [1, -1], [1.04, .95], [-.96, 1.03]].map(([x, y]) => [u + (x * w * Math.cos(r) - y * h * Math.sin(r)) / 2, v + (x * w * Math.sin(r) + y * h * Math.cos(r)) / 2]);
function sweep(b, st, n, opts) {
  return b.loft(st.map(({ p, d, rx, rz, f = 0 }) => {
    const u = unit(add([1, 0, 0], d, -d[0])), v = cross(d, u), o = [];
    for (let j = 0; j < n; j++) { const a = j / n * TAU, k = 1 + f * Math.max(0, Math.sin(a + .45)) ** 2; o.push(add(add(p, u, Math.cos(a) * rx * k), v, Math.sin(a) * rz * k)); }
    return o;
  }), opts);
}
/** One mass of hair: a tapering, ridged leaf along a path. from = the point it grows away from. */
const LEAF = [[-1, -.1], [-.55, .75], [.15, 1], [.7, .6], [1, -.1], [0, -.9]];
function lock(b, pts, w, t, rows, from = [0, .13, -.01], tip = .86) {
  const C = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal'), R = [];
  for (let i = 0; i <= rows; i++) {
    const u = i / rows, p = C.getPoint(u).toArray(), d = C.getTangent(u).toArray(); let n = unit(sub(p, from)); n = unit(add(n, d, -dot(n, d)));
    const s = cross(d, n), f = Math.min(1, .45 + 2 * u) * (1 - tip * ss(.5, 1, u)); R.push(LEAF.map(([x, y]) => add(add(p, s, x * w * .5 * f), n, y * t * (.35 + .65 * f))));
  }
  b.loft(R);
}

// ───────────────────────── skinning ─────────────────────────
function skins(D) {
  const I = Object.fromEntries(D.bones.map((b, i) => [b.name, i])), pair = (a, b, t) => [I[a], 1 - t, I[b], t], only = (n) => () => [I[n], 1, 0, 0], side = (s) => (s > 0 ? 'l' : 'r'), hs = D.headS, lw = D.lipW;
  const torso = (y) => (y < (D.spineY + D.chestY) / 2 ? pair('root', 'spine', ss(D.spineY - .06, D.spineY + .06, y)) : pair('spine', 'chest', ss(D.chestY - .08, D.chestY + .08, y)));
  const jaw = (x, v, z) => { const w = .0002 + .034 * ss(lw * .60, lw * 1.5, x); return ss(.0450 + w, .0450 - w, v) * ss(-.040, .026, z); };
  const unhead = (x, y, z) => [x / hs, (y - D.headY) / hs, (z - D.headZ) / hs];
  return {
    only,
    face: (X, Y, Z) => {
      const [x, v, z] = unhead(X, Y, Z), u = Math.abs(x), k = z < .02 ? 0 : Math.max(0, .85 * bell(u - .030, .020) * bell(v - .139, .011) - .09) * 1.1;
      return k > .02 ? pair('head', (x > 0 ? 'l' : 'r') + 'Brow', k) : pair('head', 'jaw', jaw(u, v, z));
    },
    beard: (X, Y, Z) => { const [x, v, z] = unhead(X, Y, Z); return v > .022 ? pair('head', 'jaw', Math.max(jaw(Math.abs(x), v, z), .0)) : pair('jaw', 'beard', ss(.022, -.085, v)); },
    hair: (X, Y, Z) => pair('head', 'hair', ss(.120, .015, unhead(X, Y, Z)[1])),
    hood: (X, Y, Z) => pair('head', 'chest', ss(.030, -.055, unhead(X, Y, Z)[1])),
    scarf: (x, y) => pair('chest', 'scarf', ss(D.neckY - .055, D.neckY - .13, y)),
    neck: (x, y) => (y < D.neckY + .035 ? pair('chest', 'neck', ss(D.neckY - .05, D.neckY + .02, y)) : pair('neck', 'head', ss(D.neckY + .035, D.neckY + .10, y))),
    coat: (x, y, z) => { if (y >= D.hipY) return torso(y); const t = (Math.atan2(z / .19, x / .22) / (PI / 3) + 6) % 6, i = Math.floor(t) % 6; return pair(SKIRT[i][0], SKIRT[(i + 1) % 6][0], ss(.12, .88, t - Math.floor(t))); },
    arm: (s) => (x, y) => { const p = side(s), S = D.shoulder[1], L = D.elbow[1]; return y > (S + L) / 2 ? pair('chest', p + 'UpperArm', .35 + .65 * ss(S + .06, S - .07, y)) : pair(p + 'UpperArm', p + 'ForeArm', ss(L + .055, L - .055, y)); },
    palm: (s) => (x, y) => pair(side(s) + 'ForeArm', side(s) + 'Hand', ss(D.wrist[1] + .024, D.wrist[1] - .020, y)),
    /** Finger i (4 = thumb): each joint bends over a short soft zone. */
    finger: (s, i) => {
      const p = side(s), h = D.handScale, W = D.wrist, names = [p + 'Hand', ...[0, 1, 2].map((j) => (i < 4 ? `${p}F${i}${j}` : `${p}T${j}`))], f = i < 4 ? FINGERS[i] : THUMB, l = f.len, J = f.joints;
      return (x, y, z) => {
        const q = [(x * s - W[0]) / h, (y - W[1]) / h, (z - W[2]) / h], t = dot(sub(q, f.at), f.dir), j = t < l * J[1] / 2 ? 0 : t < l * (J[1] + J[2]) / 2 ? 1 : 2;
        return pair(names[j], names[j + 1], ss(l * J[j] - f.soft[j], l * J[j] + f.soft[j], t));
      };
    },
    leg: (s) => (x, y) => pair(side(s) + 'Thigh', side(s) + 'Shin', ss(D.kneeY + .075, D.kneeY - .075, y)),
    shaft: (s) => (x, y) => pair(side(s) + 'Shin', side(s) + 'Foot', ss(D.ankleY + .07, D.ankleY - .005, y)),
    shoe: (s) => (x, y, z) => pair(side(s) + 'Foot', side(s) + 'Toe', ss(D.ball - .020, D.ball + .018, z)),
  };
}

// ───────────────────────── head ─────────────────────────
const ZC = -.012;
/** How far the face comes forward at x (signed) and height v: the shared clay, with a nose that may have been broken once. */
const features = (X, v, F) => clay(Math.abs(X - (F.bent || 0) * bell(v - .096, .015)), v, F);
function headPoint(a, yF, yB, w, zf, zb, pw) { const c = Math.cos(a), s = Math.sin(a), e = 2 / pw; return [spow(c, e) * w, yB + (yF - yB) * (1 + s) / 2, ZC + (s > 0 ? s ** e * (zf - ZC) : -((-s) ** e) * (ZC - zb))]; }
function headForm(K, F) { const k = curve(K); return (a, v) => { const [yB, w, zf, zb, pw] = k(v), p = headPoint(a, v, yB, w, zf, zb, pw), s = Math.sin(a); if (s > 0) p[2] += features(p[0], v, F) * Math.min(1, s * 3); return p; }; }
const HEAD_ROWS = [
  [0, .008, .018, .028, .0345, .0375, .0402, .0425, .0444, .0448, .0452, .0457, .0480, .0505, .0535, .059, .0635, .0670, .0700, .0735, .0775, .084, .091, .098, .1045, .1105, .1165, .1225, .129, .135, .141, .149, .160, .178, .200, .220, .2340],
  [0, .014, .0295, .0398, .0505, .066, .0760, .096, .118, .1385, .165, .200, .230],
];
/** H = { form, F, tone { skin, lip, brow, iris, beard, red }, brow, ears }. The mouth is a real slit that opens with the jaw, with teeth and dark behind it. */
function buildHead(b, D, W, H, lod) {
  const { form, F, tone } = H, vs = HEAD_ROWS[lod], n = lod ? 12 : 36, A = [], shade = mix(tone.skin, PAL.umber, .20), dark = mix(mix(PAL.oxblood, PAL.umber, .45), tone.skin, .16), mouth = mix(tone.skin, tone.lip, .62), look = H.eye, asym = lod ? 0 : H.asym || 0;
  for (let j = 0; j < n; j++) { const t = j / n * TAU; A.push(t + .6 * Math.cos(t)); }
  const under = [[.026, .080, .034, .030, -.045], [.006, .062, .046, .068, -.056]].slice(lod), rings = under.map((u) => A.map((a) => headPoint(a, ...u, 1.8)));
  for (const v of vs) rings.push(A.map((a) => { const p = form(a, v); if (!lod && Math.abs(v - .0450) < .0003 && Math.sin(a) > 0) p[2] -= .011 * ss(F.lipW, F.lipW * .72, Math.abs(p[0])); return p; }));
  b.skin = W.face;
  b.paint(tone.skin).loft(rings, { colorAt: (i, j) => {
    if (i < under.length) return shade;
    const v = vs[i - under.length], p = rings[i][j], x = Math.abs(p[0]); if (Math.sin(A[j]) < 0) return null;
    if (!lod && Math.abs(v - .0450) < .0003 && x < F.lipW * 1.02) return dark;
    const lip = ss(F.lipW + .002, F.lipW - .004, x) * ss(.0350, .0380, v) * ss(.0545, .0515, v), nostril = lod ? 0 : bell(x - .0072, .0038) * bell(v - .0684, .0022);
    if (nostril > .15) return mix(tone.skin, PAL.umber, .52 * nostril);
    let c = tone.skin; const eye = bell(x - .031, .019) * bell(v - .1130, .0125), red = tone.red * Math.min(1, bell(x - .046, .018) * bell(v - .090, .016) + bell(x, .014) * bell(v - .076, .011) + .5 * bell(x, .05) * bell(v - .165, .02)), stub = tone.beard * ss(.070, .046, v) * ss(-.02, .02, p[2]);
    const fold = (F.fold || 0) * bell(x - .0168 - (.0730 - v) * .52, .0055) * ss(.034, .048, v) * ss(.081, .068, v);
    if (red > .04) c = mix(c, PAL.rust, .24 * red); if (eye > .06) c = mix(c, mix(PAL.umber, PAL.rust, .45), .15 * eye); if (fold > .05) c = mix(c, PAL.umber, .10 * fold);
    if (stub > .01) c = mix(c, tone.brow, stub); if (lip > .05) c = mix(c, mouth, lip); return c;
  } });
  const face = frontOf(form), [ex, ey] = EYE, ez = D.eyeZ;
  for (const [p, s] of [['l', 1], ['r', -1]]) {
    b.skin = W.only(p + 'Brow'); b.paint(tone.brow);
    b.at({ sx: s, y: s * asym }, () => patch(b, (u, v) => { const q = face(u * s, v); return [q[0] * s, q[1], q[2]]; }, lod ? thin(H.brow) : densify(H.brow, .012), { off: lod ? .0040 : .0024, th: .0075, bevel: .0014, inner: [.5], puff: .0007 }));
    b.at({ x: s * ex, y: ey, z: ez }, () => {
      b.skin = W.only(p + 'Eye');
      const cap = (r, from, to, k, lift = 0) => b.loft([from, (from + to) / 2, to].map((q) => Array.from({ length: k }, (_, i) => { const a = i / k * TAU; return [Math.sin(q) * Math.cos(a) * r, Math.sin(q) * Math.sin(a) * r, Math.cos(q) * r + lift]; })), { capStart: false });
      if (lod) { b.paint(mix(PAL.umber, PAL.ink, .6), { gloss: .2 }).ball({ r: EYE_R, seg: 6, rows: 4 }); return; }
      b.paint(mix(tone.skin, PAL.bone, .55), { gloss: .10 }).ball({ r: EYE_R, seg: 12, rows: 7 });
      b.paint(tone.iris, { gloss: .18 }); cap(EYE_R + .0003, look.iris / EYE_R, .02, 14); b.paint(mix(PAL.ink, tone.iris, .12), { gloss: .25 }); cap(EYE_R + .0006, .19, .02, 9);
      b.paint(PAL.white, { glow: .22 }).ball({ r: .0010, x: .0024, y: .0026, z: EYE_R - .0002, seg: 5, rows: 3 });
    });
    if (lod) continue;
    b.at({ x: s * ex, y: ey, z: ez }, () => { // lids are thin shells about the eye, so they close and follow the gaze like real ones
      const shell = (edge, far, tint, rim) => { const row = (al, r) => Array.from({ length: 9 }, (_, i) => { const q = lerp(-1.42, 1.42, i / 8), al2 = al(Math.max(.02, Math.cos(q)) ** .55); return [r * Math.sin(q), r * Math.cos(q) * Math.sin(al2), r * Math.cos(q) * Math.cos(al2)]; }); b.paint(tint).loft([row((c) => edge * c, EYE_R - .0004), row((c) => edge * c, EYE_R + .0012), ...[.12, .35, .65, 1].map((k) => row((c) => lerp(edge * c, far, k), EYE_R + .0014))], { closed: false, colorAt: (i) => (i < 2 ? rim : null) }); };
      b.skin = W.only(p + 'Lid'); shell(Math.asin(look.up / EYE_R), 1.85, mix(tone.skin, PAL.umber, .10), mix(tone.skin, PAL.umber, .62)); b.skin = W.only(p + 'Low'); shell(-Math.asin(look.down / EYE_R), -1.60, mix(tone.skin, mix(PAL.umber, PAL.rust, .5), .07), mix(tone.skin, PAL.rust, .16));
    });
  }
  if (!lod) { // teeth, uneven, just behind the lips; the lower edge disappears behind the lower lip
    b.skin = W.only('head'); b.paint(mix(PAL.bone, PAL.ochre, .30), { k: .86 });
    b.loft(Array.from({ length: 9 }, (_, i) => { const u = lerp(-.80, .80, i / 8) * F.lipW, z = face(u, .0480)[2] - .0085, y0 = .0428 + .0007 * Math.sin(i * 2.7); return [[u, y0, z], [u, .0510, z + .0010], [u, .0510, z - .004], [u, y0, z - .004]]; }));
  }
  b.skin = W.only('head');
  if (H.ears) for (const s of [1, -1]) b.at({ sx: s }, () => b.at({ x: .0700, y: .1050, z: -.0170, ry: HALF - .46, rx: -.08 }, () => {
    const k = lod ? 6 : 12, lay = lod ? [[.7, -.010], [1, .007], [.5, .008]] : [[.55, -.012], [.95, .001], [1, .007], [.84, .0095], [.62, .0040], [.25, .0015]], rim = (t, q, z) => { const S = Math.sin(t); return [Math.cos(t) * .0175 * q * (1 + .22 * S), S * .0325 * q, z]; };
    b.paint(mix(tone.skin, PAL.rust, .22 * tone.red)).loft(lay.map(([q, z]) => Array.from({ length: k }, (_, i) => rim(i / k * TAU, q, z))), { capStart: false, colorAt: (i) => (i >= 4 ? shade : null) });
    if (!lod) { b.tube(Array.from({ length: 8 }, (_, i) => rim(lerp(3.45, -1.05, i / 7), .93, .0095)), taper([.0014, .0024, .0028, .0028, .0027, .0025, .0022, .0014]), 5); b.tube(Array.from({ length: 5 }, (_, i) => rim(lerp(1.75, -.75, i / 4), .60, .0066)), taper([.0010, .0021, .0024, .0021, .0012]), 5); }
  }));
}
/** Points a little outside the skull: d = angle away from the front, v = height. */
const overSkull = (form, n, vAt, off) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, d = Math.abs(Math.atan2(Math.sin(a - HALF), Math.cos(a - HALF))), p = form(a, vAt(d, a)); return add(p, unit([p[0], (p[1] - .125) * .8, p[2] + .01]), typeof off === 'function' ? off(d, a) : off); });
/** Cropped or matted hair lying on the skull. line = rows [angle from the front, height of the hairline]. */
function hairShell(b, form, line, thick, n, us, clump = 0) { const L = curve(line); b.loft([overSkull(form, n, (d) => L(d)[0], -.005), ...us.map((u) => overSkull(form, n, (d) => lerp(L(d)[0], .2355, u), (d, a) => thick * ss(-.05, .35, u) + clump * Math.cos(7 * a + 5 * u) * Math.sin(PI * u)))], { capStart: false }); }
/** Knitted hat: a turned-up band and a crown that sags to the back. line = [front, side, back] heights. */
function beanie(b, form, [f, sd, bk], col, lod, slouch = .02) {
  const L = curve([[0, f], [HALF, sd], [PI, bk]]), n = lod ? 12 : 24, rib = (o) => (d, a) => o + (lod ? 0 : .0011 * Math.cos(15 * a));
  const band = [[0, .002], [.001, .0125], [.012, .0160], [.030, .0165], [.042, .0140], [.044, .0060]];
  b.paint(mix(col, PAL.ink, .16)); b.loft((lod ? thin(band) : band).map(([v, o]) => overSkull(form, n, (d) => L(d)[0] + v, rib(o))), { capStart: false, capEnd: false });
  b.paint(col); b.loft((lod ? [.16, .55, 1] : [.12, .22, .38, .55, .72, .88, 1]).map((u) => overSkull(form, n, (d) => lerp(L(d)[0] + .030, .2350, u), (d, a) => .0095 + .010 * Math.sin(PI * Math.min(1, u * 1.1)) + .0016 * Math.cos(5 * a + 9 * u)).map((p) => [p[0], p[1] + slouch * .55 * u * u, p[2] - slouch * u * u])), { capStart: false });
}
/** A beard as one combed-out mass on the jaw. top = rows [angle from the front, height] of its upper edge; L = length below the chin. */
function beard(b, form, { top, L, w = .062, thick = .012, side = 1.70, lean = 0, col }, lod) {
  const T = curve(top), m = lod ? 6 : 17, wave = (d, u) => (lod ? 0 : .0038 * Math.cos(9 * d + 3 * u) + .0020 * Math.cos(17 * d - 5 * u));
  const ringAt = (u) => {
    const fr = Array.from({ length: m }, (_, i) => {
      const d = lerp(side, -side, i / (m - 1)), a = HALF - d, ed = 1 - ss(side * .72, side, Math.abs(d)), k = Math.min(1, u / .42), q = form(a, lerp(T(Math.abs(d))[0], .004, k)), n = unit([q[0], (q[1] - .07) * .6, q[2] + .01]);
      const on = add(q, n, u === 0 ? -.004 : (thick * ss(0, .35, u) + wave(d, u)) * (.35 + .65 * ed)); if (u <= .42) return on;
      const t = (u - .42) / .58, g = (1 - .90 * t ** 1.8), s = Math.sin(d), z = .012 + (.074 + thick) * Math.cos(d * .92) * lerp(1, .72, t); return add([s * w * g + lean * t * t, lerp(on[1], -L * (1 - .20 * (d / side) ** 2), t), z * lerp(1, .92, t)], [s, 0, Math.cos(d)], wave(d, u) * 1.5 * (1 - t));
    });
    const bk = Array.from({ length: Math.max(3, m >> 1) }, (_, i, r) => { const q = (i + 1) / ((m >> 1 || 3) + 1), p = fr[m - 1], o = fr[0]; return [lerp(p[0], o[0], clamp(q)) * .80, lerp(p[1], o[1], clamp(q)) + .002, Math.min(p[2], o[2]) - .010]; });
    return [...fr, ...bk];
  };
  b.paint(col).loft((lod ? [0, .30, .55, 1] : [0, .10, .24, .42, .56, .70, .84, .95, 1]).map(ringAt), { colorAt: (i, j) => (!lod && j % 4 === 1 ? mix(col, PAL.ink, .22) : null) });
}
const moustache = (b, w, drop, t, col, lod) => { b.paint(col); for (const s of [1, -1]) for (const [q, z] of lod ? [[1, 0]] : [[1, 0], [.72, .0035]]) lock(b, [[.001 * s, .0610, .0995 + z], [.013 * s, .0590, .0985 + z], [w * .72 * s * q, .0520 - drop * .25, .0890 + z], [w * s * q, .0440 - drop, .0755 + z]], .0165, t, lod ? 3 : 6, [0, .05, 0]); };
/** A hood pulled up. Sections run from the rim over the face to the back of the head; W = half width, T = top. Below, it runs into the shoulders. */
function hoodUp(b, { W = .097, T = .262, rim = .092, back = -.152, col, inside }, lod) {
  const m = lod ? 7 : 17, R = back - .002, arch = (z, grow, w0) => {
    const c = (z - .010) / (z > .010 ? .30 : .010 - R), q = Math.sqrt(Math.max(.004, 1 - c * c)), w = (W + grow) * q * w0, h = .120 + (T - .120 + grow) * q;
    return Array.from({ length: m }, (_, i) => { const a = lerp(-.62, PI + .62, i / (m - 1)), s = Math.sin(a), low = s < 0; return low ? [Math.cos(a) * w * 1.04, .120 + s / .581 * .165, z - .030 * -s] : [spow(Math.cos(a), .86) * w, .120 + (h - .120) * s ** .82, z - .012 * s]; });
  };
  const outer = lod ? [rim, .02, -.09, back] : [rim, .070, .035, -.005, -.045, -.085, -.118, -.140, back], loop = (z, t) => [...arch(z, 0, 1), ...arch(z, -t, 1).reverse()];
  b.paint(col).loft([loop(rim + .001, .0005), ...outer.map((z, i) => loop(z, i === 0 ? .009 : .011))], { capStart: false, colorAt: (i, j) => (j >= m ? inside : null) });
  if (!lod) b.paint(mix(col, PAL.ink, .20)).tube(arch(rim, -.004, 1), .0058, 6);
}

/** Neck through rows [y, radius, z] with the two cords of a tense throat. */
function neck(b, rows, n, cord) {
  b.loft(rows.map(([y, r, z], i) => { const f0 = lerp(.30, 1.60, i / (rows.length - 1)); return Array.from({ length: n }, (_, j) => { const a = j / n * TAU, c = Math.cos(a), s = Math.sin(a), k = r + cord * bell(Math.abs(Math.atan2(c, s)) - f0, .32) + cord * .7 * bell(Math.atan2(c, s), .30) * bell(i / (rows.length - 1) - .6, .3); return [c * k, y, z + s * k * .97]; }); }));
}

// ───────────────────────── hands ─────────────────────────
// The city's shared hand, in the size and the condition of this man. cover = { col } = a glove without fingers, or a bandage. L.hand = { fat, bone, width }.
function buildHand(b, D, W, s, lod, skin, cover = null, own = null) {
  const h = { ...D.hand, ...own }, tone = lod ? skin : mix(skin, PAL.rust, .06);
  b.at({ sx: s }, () => b.at({ x: D.wrist[0], y: D.wrist[1], z: D.wrist[2], s: D.handScale }, () => {
    b.skin = W.palm(s); b.paint(skin).loft((lod ? [[.112, .0230, .0295], [.024, .0188, .0243]] : [[.118, .0238, .0302], [.082, .0228, .0290], [.050, .0208, .0266], [.026, .0190, .0246]]).map(([y, rx, rz]) => ring({ y, rx: rx * h.fat, rz: rz * h.fat, n: lod ? 6 : 12 })), { capEnd: false }); // the wrist runs up into the sleeve
    sculptHand(b, { skin: tone, pose: OPEN, detail: lod ? 0 : 1, fat: h.fat, bone: h.bone, width: h.width, nails: lod ? false : mix(mix(skin, mix(PAL.bone, PAL.rust, .22), .34), PAL.umber, .10), glove: cover ? cover.col : null, cut: true, bind: { palm: W.palm(s), finger: (n) => W.finger(s, HAND.names.indexOf(n)), thumb: W.finger(s, 4) } });
  }));
}

// ───────────────────────── clothes ─────────────────────────
/** Coat silhouette from rows [y, halfWidth, front z, back z, squareness]; long folds below the hinge, a torn hem when rag > 0. */
function coatForm(K, { hem, hinge, fold = .010, lean = 1.6, swing = .012, rag = 0, sag = 0, quilt = 0 }) {
  const k = curve(K), z0 = -.004;
  return (a, y) => {
    const [w, zf, zb, pw] = k(y), c = Math.cos(a), s = Math.sin(a), e = 2 / pw, q = a - HALF, down = ss(hinge, hem, y), calm = 1 - .75 * bell(Math.atan2(Math.sin(q), Math.cos(q)), .55);
    const drape = fold * calm * down * (.40 + .72 * Math.cos(5 * q + lean * (hinge - y)) + .28 * Math.cos(3 * q - 1)) + sag * calm * (Math.cos(2 * q + y * 21) * .5 + Math.cos(3 * q - y * 33) * .5) * ss(hinge - .05, hinge + .12, y) + quilt * (Math.sqrt(Math.abs(Math.sin(y * 34))) - .6);
    return [spow(c, e) * (w + drape), y - swing * down * Math.cos(q - 2.6) + rag * ss(.55, 1, down) * (Math.cos(11 * q) + .8 * Math.cos(6 * q + 1.3)), z0 + spow(s, e) * (s > 0 ? zf - z0 + drape : z0 - zb + drape)];
  };
}
const grown = (K, g) => K.map(([y, w, f, k, p]) => { const q = typeof g === 'function' ? g(y) : g; return [y, w + q, f + q, k - q, p]; });
/** Garment = { coat, hem, top, hipY }. In one piece: up the lining, round the hem, outside to the neck. */
function coatBody(b, G, lod, cloth, lining, colorAt = null) {
  const n = lod ? 14 : 30, m = lod ? 7 : 18, rows = Array.from({ length: m }, (_, i) => lerp(G.hem + .002, G.top, 1 - (1 - i / (m - 1)) ** 1.25)), row = (y, q) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, p = G.coat(a, y); return [p[0] - Math.cos(a) * q, p[1], p[2] - Math.sin(a) * q]; });
  const up = Math.min(.30, G.hipY - G.hem + .02), in_ = lod ? [[G.hem + up * .6, .016], [G.hem, .008]] : [[G.hem + up, .018], [G.hem + up * .5, .017], [G.hem + .03, .010], [G.hem, .007], [G.hem + .0005, .0015]];
  b.paint(cloth).loft([...in_.map(([y, q]) => row(y, q)), ...rows.map((y) => row(y, 0))], { capStart: false, colorAt: (i, j) => (i < in_.length - (lod ? 1 : 2) ? lining : colorAt ? colorAt(rows[Math.max(0, i - in_.length)], j / n * TAU) : null) });
  const V = row(...in_[0]), T = V.map((_, j) => [n, j, (j + 1) % n]); V.push([0, V[0][1], -.004]); b.paint(mix(lining, PAL.ink, .6)); emit(b, V, T);
}
/** Collar from one side of the throat round the nape to the other. sec = [[outward, up], ...]. */
function collarWrap(b, { a0, rx, rz, cz, y, rise, sec }, m) { const R = []; for (let k = 0; k <= m; k++) { const a = a0 - (PI + 2 * a0) * k / m, c = Math.cos(a), s = Math.sin(a); R.push(sec.map(([r, h]) => [c * (rx + r), y + h - s * rise, cz + s * (rz + r)])); } b.loft(R); }
const neckRings = (b, rows, cz, tip, n, opts) => b.loft(rows.map(([y, r]) => ring({ y, z: cz, rx: r, rz: r * .97, n, dy: (px, pz) => -pz * tip })), opts);
/** Lumpy scarf wound round the neck, both ends hanging in front. */
function scarf(b, D, W, front, { y, r, t, cz, len: l, col, two = 0 }, lod) {
  b.skin = W.neck; b.paint(col); const n = lod ? 9 : 22, k = lod ? 5 : 9;
  b.loft(Array.from({ length: n + 1 }, (_, i) => { const a = i / n * TAU, c = Math.cos(a), s = Math.sin(a), q = t * (1 + .16 * Math.cos(3 * a + 1) + .10 * Math.cos(7 * a)); return Array.from({ length: k }, (_, j) => { const f = j / k * TAU, o = Math.cos(f) * q * .82; return [c * (r + o), y - s * .030 + Math.sin(f) * q * 1.25, cz + s * (r * .96 + o)]; }); }), { capStart: false, capEnd: false });
  b.skin = W.scarf;
  for (const [u, L, q] of [[.030, l, 1], [-.012, l * .72, .55]]) { const y0 = y - .030, vs = Array.from({ length: lod ? 4 : 9 }, (_, i, a) => y0 - L * i / (lod ? 3 : 8)); if (two) b.paint(q === 1 ? col : mix(col, PAL.ink, .15)); strip(b, front, vs, (v) => { const w = .034 * (1 + .25 * ss(y0, y0 - L, v)), o = .020 + .010 * q + .020 * ss(y0 - .07, y0, v), c = u + .02 * Math.sin((y0 - v) * 9) * q; return [[c - w, o - .012], [c - w, o - .003], [c - w * .3, o + .002], [c + w * .4, o - .001], [c + w, o - .002], [c + w, o - .012]]; }); }
}
/** Rope, cord or a necktie round the waist, knotted, with two ends hanging. */
function belt(b, G, front, y, { r = .0085, col, flat = false, off = .010, ends = [.20, .13] }, lod) {
  const n = lod ? 14 : 26, hoop = (h, o) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, p = G.coat(a, y), t = .006 * Math.sin(2 * a + 1); return [p[0] + Math.cos(a) * o, y + h + t, p[2] + Math.sin(a) * o]; }), h = flat ? r * 2.2 : r;
  b.paint(col).loft([[-h, .001], [-h * .75, off], [0, off + r * .45], [h * .75, off], [h, .001]].map(([q, o]) => hoop(q, o)), { capStart: false, capEnd: false });
  patch(b, front, densify(square(.030, y - .002, .040, .036, .4), lod ? 9 : .02), { off: off + r + .010, th: .020 + r, bevel: .005, puff: .006 });
  ends.forEach((L, i) => { const u = .024 + i * .020, w = flat ? .016 : r * .95; strip(b, front, Array.from({ length: lod ? 3 : 6 }, (_, k) => y - .008 - L * k / (lod ? 2 : 5)), (v) => { const c = u + (y - v) * (i ? .22 : -.16), o = off + .006, q = w * (flat ? 1 + .5 * (y - v) / L : 1); return [[c - q, o - .008], [c - q, o], [c, o + (flat ? .003 : r)], [c + q, o], [c + q, o - .008]]; }); });
}
/** Knotted plastic bag full of soft things, hanging off its own bone. */
function bag(b, D, W, S, k, col, lod) {
  const p = D.pos['bag' + S]; b.skin = W.only('bag' + S); b.paint(col, { gloss: .26 }); const n = lod ? 7 : 11;
  b.at({ x: p[0], y: p[1], z: p[2], s: k }, () => {
    b.loft((lod ? [[.012, 0], [.050, -.07], [.082, -.17], [.02, -.27]] : [[.006, .022], [.013, .010], [.009, -.012], [.024, -.036], [.052, -.070], [.074, -.115], [.083, -.170], [.076, -.220], [.050, -.255], [.010, -.268]]).map(([r, y], i) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, q = r * (1 + (r > .02 ? .13 * Math.cos(3 * a + i * .7) + .07 * Math.cos(5 * a - i) : .1 * Math.cos(5 * a))); return [Math.cos(a) * q * .82, y, Math.sin(a) * q]; })));
    if (!lod) for (const s of [1, -1]) lock(b, [[0, .004, 0], [.010, .030, .016 * s], [.022, .038, .036 * s], [.030, .026, .052 * s]], .030, .004, 5, [0, -.05, 0], .5);
  });
}
const SLEEVE = [[-.050, .012, .014], [-.045, .040, .046], [-.028, .061, .068], [-.004, .0705, .0765], [.020, .0690, .0755], [.07, .0650, .0720], [.14, .0615, .0680], [.205, .0595, .0650, .04], [.250, .0560, .0605, -.09], [.284, .0575, .0625, .12], [.318, .0562, .0605, -.09], [.355, .0572, .0615, .08], [.41, .0538, .0578], [.455, .0512, .0552, .07], [.490, .0482, .0522, -.05], [.520, .0500, .0535, .05], [.545, .0480, .0515], [.5505, .0455, .0490], [.530, .038, .042], [.531, .016, .020]];
function armAt(D, t) { const a = sub(D.elbow, D.shoulder), d1 = unit(a), d2 = unit(sub(D.wrist, D.elbow)), l = len(a), k = ss(l - .05, l + .05, t); return { p: t < l ? add(D.shoulder, d1, t) : add(D.elbow, d2, t - l), d: unit([lerp(d1[0], d2[0], k), lerp(d1[1], d2[1], k), lerp(d1[2], d2[2], k)]) }; }
/** r = girth, over = how far past the wrist it hangs (negative = too short), puffs = quilted bulges, cuff = colour of the last part. */
function sleeve(b, D, W, s, lod, { r = 1, over = 0, puffs = 0, col, cuff = null, upto = 1 }) {
  const total = len(sub(D.elbow, D.shoulder)) + len(sub(D.wrist, D.elbow)), kt = (total + over) / .566; let rows = SLEEVE; if (lod) rows = [0, 2, 4, 7, 9, 12, 16, 18, 19].map((i) => SLEEVE[i]);
  b.skin = W.arm(s); b.paint(col); b.at({ sx: s }, () => sweep(b, rows.map(([t, rx, rz, f = 0]) => { const g = r * (1 + (t > 0 && t < .52 ? puffs * Math.abs(Math.sin(t * 34)) : 0)); return { ...armAt(D, t * (t > 0 ? kt : 1) * upto), rx: rx * g, rz: rz * g, f }; }), lod ? 6 : 12, { capEnd: false, colorAt: (i) => (rows[i][0] > .525 && i >= rows.length - 2 ? mix(col, PAL.ink, .6) : cuff && rows[i][0] >= .52 ? cuff : null) }));
}
// Trouser rows on the man of people.js; they are mapped onto each character's own joints. [y, rx, rz, z, front fold, back fold]
const LEG = [[.86, .076, .082], [.72, .072, .078], [.60, .0655, .073], [.545, .0650, .072, .002, 0, .006], [.505, .0635, .071, .005, .004, -.006], [.470, .0635, .070, .002, -.002, .007], [.43, .0605, .0685, -.004], [.36, .0600, .0705, -.008, .003, 0], [.27, .0570, .0670, -.005, -.003, .004], [.205, .0565, .0665, -.001, .006, -.003], [.165, .0545, .0650, .002, -.004, .005], [.128, .0600, .072, .004, .008, -.004], [.095, .0580, .072, .006, -.002, .006], [.060, .0600, .078, .010], [.057, .0560, .074, .010], [.085, .044, .060, .004], [.088, .030, .042]];
const legY = (D) => (y) => (y < .085 ? y / .085 * D.ankleY : y < .50 ? lerp(D.ankleY, D.kneeY, (y - .085) / .415) : lerp(D.kneeY, D.hipY, (y - .50) / .43));
/** cols: { col, low (colour below), from } ; patches = [[side, u, height, w, h, turn, colour]]. */
function trousers(b, D, W, s, lod, { r = 1, col, low = null, from = 0, last = LEG.length, patches = [] }) {
  const Y = legY(D), rows = (lod ? [0, 2, 4, 6, 9, 13, 14, 16] : LEG.map((_, i) => i)).filter((i) => i < last).map((i) => LEG[i]), at = curve(LEG.slice(0, 14).map(([y, x, z, c = 0]) => [y, x, z, c]).reverse());
  b.skin = W.leg(s); b.paint(col); b.loft(rows.map(([y, rx, rz, z = 0, ff = 0, fb = 0]) => ring({ x: s * D.hipX, y: Y(y), z, rx: rx * r, rz: rz * r, n: lod ? 7 : 12 }).map((p) => { const d = (p[2] - z) / (rz * r); return [p[0], p[1] + (y < .13 ? .008 * d : 0), p[2] + Math.sign(d) * (d > 0 ? ff : fb) * d * d]; })), { capEnd: false, colorAt: (i) => (low && rows[i][0] < from ? low : null) });
  if (lod) return;
  const surf = (u, y) => { const [rx, rz, z] = at(y), q = clamp(u / (rx * r), -.95, .95); return [s * D.hipX + u, Y(y), z + rz * r * Math.sqrt(1 - q * q) + .003]; };
  for (const [sd, u, y, w, h, t, c] of patches) if (sd === s) { b.paint(c); patch(b, surf, densify(square(u, y, w, h, t), .026), { off: .0055, th: .012, bevel: .0025, inner: [.55] }); }
}
const UPPER = [[-.070, .018, .028, .050], [-.064, .029, .028, .078], [-.045, .036, .028, .098], [-.010, .038, .027, .110], [.025, .039, .025, .106], [.060, .042, .020, .084, -.001], [.100, .0470, .016, .064, -.003], [.150, .0465, .014, .0590, -.0050], [.172, .0390, .014, .0520, -.006], [.190, .028, .015, .042, -.007], [.199, .013, .016, .031, -.007]];
const SOLE = [[-.076, .026, 0, .030], [-.069, .035, 0, .030], [-.022, .041, 0, .029], [-.018, .040, .010, .029], [.030, .041, .007, .026], [.070, .046, 0, .022, -.001], [.100, .050, 0, .020, -.003], [.140, .050, 0, .018, -.005], [.172, .043, .002, .018, -.006], [.194, .031, .005, .020, -.007], [.205, .014, .008, .021, -.007]];
/** Shoe; tape = colour of tape wound round the forefoot; shaft = height of a boot. */
function shoe(b, D, W, s, lod, { col, sole, tape = null, shaft = 0, wide = 1 }) {
  const n = lod ? 6 : 10, U = lod ? thin(UPPER) : UPPER, S = lod ? thin(SOLE) : SOLE, k = D.ball / .105, sec = (z, w, y0, y1, dx) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, q = Math.sin(a); return [dx + spow(Math.cos(a), .8) * w, q > 0 ? y0 + (y1 - y0) * q ** .85 : y0 + q * .004, z]; });
  b.skin = W.shoe(s); b.at({ x: s * D.hipX, sx: s * k * wide, sy: k, sz: k }, () => {
    b.paint(col, { gloss: .08 }).loft(U.map(([z, w, y0, y1, dx = 0]) => sec(z, w, y0, y1, dx)));
    b.paint(sole).loft(S.map(([z, w, y0, y1, dx = 0]) => [[dx + w, y0, z], [dx + w, y1, z], [dx - w, y1, z], [dx - w, y0, z]]), { flat: true });
    if (lod) return;
    if (tape) b.paint(tape, { gloss: .16 }).loft([[.074, .0432, .0], [.075, .0475, 1], [.086, .0490, 1], [.104, .0500, 1], [.122, .0502, 1], [.124, .0470, 0]].map(([z, w, o]) => sec(z, w + .001, .012, lerp(.080, .0625, (z - .06) / .06) + .004 * o - (o ? 0 : .003), -.002)), { capStart: false, capEnd: false });
    else for (const z of [.030, .046, .062]) b.paint(mix(col, PAL.bone, .45)).tube([[-.026, .078 - (z - .03) * .55, z + .004], [-.012, .094 - (z - .03) * .62, z], [.012, .094 - (z - .03) * .62, z + .003], [.026, .078 - (z - .03) * .55, z]], .0030, 5);
  });
  if (shaft) { b.skin = W.shaft(s); b.paint(col, { gloss: .08 }); b.loft((lod ? [[.06, .046, .056, 0], [shaft, .068, .075, 0], [shaft - .01, .055, .06, 0]] : [[.055, .044, .055, -.004], [.085, .047, .058, -.002], [.115, .050, .058, 0], [.150, .056, .063, 0], [shaft - .012, .066, .073, 0], [shaft, .069, .076, 0], [shaft + .004, .066, .073, 0], [shaft - .010, .056, .062, 0]]).map(([y, rx, rz, z]) => ring({ x: s * D.hipX, y, z, rx: rx * k, rz: rz * k, n: lod ? 7 : 12 })), { capEnd: false }); }
}

/** Coat opening: an edge of cloth that crosses the front, drawn down from the throat to the hem. */
function placket(b, front, G, lod, col, lean = 0) { const o = lod ? 1.6 : 1, n = lod ? 5 : 11, top = G.throat; b.paint(col); strip(b, front, Array.from({ length: n }, (_, i) => lerp(top, G.hem + .004, i / (n - 1))), (y) => { const u = lean * (top - y); return [[u - .034, -.005], [u - .034, .0050 * o], [u - .031, .0072 * o], [u + .014, .0062 * o], [u + .058, -.004]]; }); }
/** Bare V at the throat showing what is worn underneath: colours from the outside in. */
function layers(b, front, D, G, lod, cols) { cols.forEach((c, i) => { const k = 1 - .30 * i, t = G.throat; b.paint(c); patch(b, front, densify([[0, t - .01 + .05 * i], [.048 * k, t + .10], [.074 * k, D.neckY + .004], [.030 * k, D.neckY + .022], [-.030 * k, D.neckY + .022], [-.074 * k, D.neckY + .004], [-.048 * k, t + .10]], lod ? 9 : .045), { off: .0032 + .0045 * i, th: .008, bevel: 0, inner: [.6, .25] }); }); }
function lapels(b, front, D, G, lod, col, w = 1) {
  b.paint(col); const t = G.throat, N = D.neckY;
  for (const s of [1, -1]) b.at({ sx: s }, () => patch(b, front, densify([[-.004, t - .012], [.050 * w, t + .055], [.108 * w, N - .110], [.098 * w, N - .062], [.090, N - .012], [.062, N + .010], [.050, N - .060], [.018, t + .075]], lod ? 9 : .034), { off: (s > 0 ? .015 : .012) * (lod ? 1.5 : 1), th: .014, bevel: .003, inner: [.55], c: [.055 * w, N - .095], puff: .004 }));
}
/** Stuffed pocket: a swollen bag of cloth, its flap, and what sticks out of it. */
function pocket(b, front, u, y, w, h, col, lod, stuff = null) {
  b.paint(mix(col, PAL.ink, .10)); patch(b, front, densify([[u - w * .52, y + h / 2], [u + w * .52, y + h / 2], [u + w * .56, y - h * .3], [u + w * .40, y - h * .54], [u - w * .42, y - h * .52], [u - w * .56, y - h * .3]], lod ? 9 : .034), { off: .008, th: .014, bevel: .004, inner: [.75, .4], puff: .019 });
  if (lod) return;
  if (stuff) { b.paint(stuff); const p = onSurf(front, u + w * .10, y + h * .46, .018); b.at({ x: p[0], y: p[1], z: p[2], ry: Math.sign(u) * .35, rz: -.16 * Math.sign(u) }, () => b.box({ w: w * .60, h: .075, d: .020, y: -.035, ch: .006 }).box({ w: w * .48, h: .060, d: .012, x: .012, y: -.010, z: .012, ch: .004 })); }
  b.paint(col); patch(b, front, densify([[u - w * .56, y + h * .56], [u + w * .56, y + h * .52], [u + w * .54, y + h * .20], [u - w * .54, y + h * .14]], .034), { off: .0265, th: .030, bevel: .003, inner: [.6], puff: .004 });
}

// ───────────────────────── looming: the body ─────────────────────────
// Two metres of man. A bull neck pushed forward, a back that has been bent over bins and doorways for years.
const LK = [
  [.50, .282, .222, -.226, 2.3], [.75, .266, .214, -.214, 2.3], [1.00, .246, .206, -.198, 2.3], [1.12, .238, .204, -.190, 2.4], [1.25, .242, .198, -.196, 2.5], [1.38, .252, .184, -.212, 2.6], [1.47, .258, .160, -.222, 2.6],
  [1.54, .250, .140, -.214, 2.5], [1.585, .206, .124, -.194, 2.4], [1.615, .152, .114, -.172, 2.3], [1.645, .106, .108, -.142, 2.2],
];
const LOOM = {
  rootY: 1.02, spineY: 1.14, chestY: 1.34, neckY: 1.615, neckZ: .004, headY: 1.672, headZ: .058, headS: 1.10, eyeZ: .0634, lipW: .0256,
  hipX: .108, hipY: 1.00, kneeY: .535, ankleY: .096, heel: -.078, ball: .122, legR: .100, calfR: .092,
  shoulder: [.236, 1.552, -.012], elbow: [.312, 1.234, -.018], wrist: [.346, .944, .026], handScale: 1.15, hand: { fat: 1.14, bone: .35, width: 1.07 }, bagX: .250, bagY: .985,
  hem: .50, breath: 1.3, breathe: 4.2, blink: 5.6, lid: .11,
};
LOOM.coat = coatForm(LK, { hem: .50, hinge: 1.00 }); ready(LOOM);
const LOOM_FACE = [
  [0, .062, .0520, .0870, -.060, 1.90], [.012, .068, .0605, .0930, -.072, 2.00], [.028, .078, .0670, .0900, -.083, 2.08], [.045, .088, .0712, .0900, -.090, 2.14], [.070, .100, .0745, .0888, -.096, 2.18], [.095, .114, .0765, .0875, -.100, 2.22],
  [.118, .128, .0765, .0880, -.102, 2.3], [.136, .141, .0760, .0925, -.102, 2.35], [.160, .162, .0770, .0925, -.102, 2.3], [.185, .185, .0770, .0870, -.100, 2.2], [.205, .205, .0705, .0750, -.090, 2.1], [.222, .222, .0535, .0530, -.066, 2], [.232, .232, .0290, .0270, -.038, 2], [.2355, .2355, .0080, .0050, -.016, 2],
];
/** A face of one's own: one of the sixteen in anatomy.js, laid over the skull this character has. F overrides, bent = the nose. */
function ownHead(rows, seed, base, age, F, tone, ears) {
  const who = someone(seed, { base, age }), f = { ...who.F, bent: .002, ...F };
  return { F: f, form: headForm(faceRows(rows, { w: who.w.map((x) => 1 + (x - 1) * .8), long: who.long }), f), tone, brow: browLine(who), eye: who.eye, asym: who.asym, ears };
}
const loomHead = (seed, base, age, F, tone, ears) => ownHead(LOOM_FACE, seed, base, age, F, tone, ears);
const NECK_L = [[1.56, .092, .004], [1.62, .0800, .008], [1.66, .0740, .018], [1.70, .0705, .030], [1.75, .0690, .040]];

// Three men. 0: greatcoat, rope, knitted hat, a beard like a doormat. 1: work jacket with a dark yoke, bedroll across the back, shaved skull. 2: parka, hood up, scarf, long moustache.
const LOOM_LOOKS = [
  {
    skin: mix(PAL.skinA, PAL.rust, .16), hem: .50, throat: 1.36, grow: .006, rag: .010, fold: .016, cloth: mix(PAL.umber, PAL.slate, .38), lining: mix(PAL.oxblood, PAL.umber, .5),
    head: loomHead(11, 'aquiline', .75, { brow: 1.25, bent: .003 }, { skin: mix(PAL.skinA, PAL.rust, .16), lip: mix(PAL.skinA, PAL.oxblood, .42), brow: mix(PAL.granite, PAL.umber, .45), iris: mix(PAL.slate, PAL.steel, .5), beard: .30, red: 1 }, false),
    top(b, D, W, H, lod) {
      b.skin = W.beard; const c = mix(PAL.granite, PAL.umber, .40); beard(b, H.form, { top: [[0, .0330], [.35, .0350], [.75, .0560], [1.25, .0760], [1.75, .0960]], L: .115, w: .078, thick: .019, col: c, lean: .010 }, lod);
      b.skin = W.only('head'); moustache(b, .040, .006, .0085, mix(c, PAL.bone, .16), lod); beanie(b, H.form, [.1500, .1180, .0800], PAL.rust, lod, .026);
      if (!lod) { b.paint(mix(c, PAL.ink, .15)); for (const s of [1, -1]) lock(b, [[.076 * s, .130, -.020], [.086 * s, .098, -.030], [.083 * s, .060, -.045], [.078 * s, .030, -.050]], .040, .012, 5); }
    },
    body(b, D, W, G, front, back, lod) {
      layers(b, front, D, G, lod, [mix(PAL.bottle, PAL.umber, .25), mix(PAL.oxblood, PAL.umber, .2)]); placket(b, front, G, lod, G.cloth, .02); lapels(b, front, D, G, lod, mix(G.cloth, PAL.slate, .28), 1.15);
      pocket(b, front, .150, .905, .165, .155, G.cloth, lod, mix(PAL.bone, PAL.sand, .30)); pocket(b, front, -.155, .895, .165, .160, G.cloth, lod);
      b.paint(mix(PAL.camel, PAL.umber, .30)); if (!lod) { patch(b, front, densify(square(-.140, 1.235, .095, .110, .10), .03), { off: .0065, th: .010, inner: [.5] }); b.paint(mix(PAL.denim, PAL.slate, .3)); patch(b, back, densify(square(.090, 1.17, .130, .120, -.12), .035), { off: .0065, th: .010, inner: [.5] }); }
      belt(b, G, front, 1.115, { r: .0105, col: mix(PAL.sand, PAL.bone, .3), ends: [.27, .19] }, lod);
      bag(b, D, W, 'L', 1.15, mix(PAL.bone, PAL.steel, .25), lod); bag(b, D, W, 'R', .95, mix(PAL.navy, PAL.ink, .3), lod);
    },
    sleeves: { r: 1.24, over: -.010 }, elbow: mix(PAL.sand, PAL.umber, .45),
    collar: { rx: .108, rz: .098, cz: -.012, y: 1.655, rise: .016, a0: .84, sec: [[-.004, -.040], [.002, .034], [.010, .042], [.020, .032], [.052, -.036], [.044, -.044]] },
    hands: [{ col: mix(PAL.bottle, PAL.umber, .15), tip: .50 }, { col: mix(PAL.bone, PAL.sand, .35), tip: .42, wrap: true, only: [2, 3] }],
    legs: { r: 1.24, col: mix(PAL.soot, PAL.umber, .30) }, knees: [[1, .004, .515, .105, .125, .08, mix(PAL.slate, PAL.denim, .4)]], shoes: [{ col: PAL.umber, sole: mix(PAL.umber, PAL.ink, .5), tape: PAL.steel, wide: 1.12 }, { col: mix(PAL.umber, PAL.rust, .3), sole: PAL.ink, wide: 1.12 }],
  },
  {
    skin: mix(PAL.hairB, PAL.umber, .42), hem: .80, throat: 1.40, grow: .012, rag: .003, fold: .011, cloth: mix(PAL.ochre, PAL.umber, .38), lining: mix(PAL.slate, PAL.ink, .3),
    head: loomHead(23, 'broad', .35, { brow: 1.2, bent: 0 }, { skin: mix(PAL.hairB, PAL.umber, .42), lip: mix(mix(PAL.hairB, PAL.umber, .42), PAL.oxblood, .45), brow: PAL.hairA, iris: mix(PAL.umber, PAL.ink, .4), beard: .30, red: .5 }, true),
    top(b, D, W, H, lod) {
      b.skin = W.beard; beard(b, H.form, { top: [[0, .0320], [.40, .0350], [.80, .0500], [1.25, .0800], [1.65, .1080]], L: .034, w: .072, thick: .011, col: PAL.hairA }, lod);
      b.skin = W.only('head'); moustache(b, .036, .003, .0058, PAL.hairA, lod);
      b.paint(mix(PAL.hairA, H.tone.skin, .42)); hairShell(b, H.form, [[0, .188], [.6, .190], [.95, .160], [1.30, .118], [1.60, .130], [2.1, .070], [PI, .040]], .0022, lod ? 12 : 30, lod ? [.5, 1] : [.06, .3, .6, .85, 1]);
    },
    body(b, D, W, G, front, back, lod) {
      layers(b, front, D, G, lod, [mix(PAL.steel, PAL.slate, .4), mix(PAL.bone, PAL.granite, .35)]); placket(b, front, G, lod, G.cloth);
      const yoke = mix(PAL.soot, PAL.umber, .25); b.paint(yoke); // a dark yoke over the shoulders, front and back
      for (const s of [1, -1]) b.at({ sx: s }, () => patch(b, front, densify([[.050, 1.425], [.226, 1.425], [.232, 1.500], [.190, 1.570], [.100, 1.612], [.062, 1.560]], lod ? 9 : .04), { off: .0075 * (lod ? 1.5 : 1), th: .012, bevel: .003, inner: [.6] }));
      patch(b, back, densify([[-.226, 1.400], [.226, 1.400], [.232, 1.500], [.180, 1.580], [-.180, 1.580], [-.232, 1.500]], lod ? 9 : .055), { off: .0075 * (lod ? 1.5 : 1), th: .012, bevel: .003, inner: [.66, .33] });
      pocket(b, front, .148, 1.010, .150, .150, G.cloth, lod, mix(PAL.bottle, PAL.ink, .2)); pocket(b, front, -.150, 1.005, .150, .150, G.cloth, lod, mix(PAL.bone, PAL.granite, .3));
      belt(b, G, front, 1.125, { r: .0200, col: mix(PAL.navy, PAL.slate, .3), flat: true, ends: [.24, .17] }, lod); // an old necktie
      // Bedroll: two blankets rolled together, tied twice, carried across the shoulders.
      const wool = mix(PAL.oxblood, PAL.slate, .32), n = lod ? 7 : 18, z = -.335, y = 1.455, roll = (x, q) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, r = q * (1 + .07 * Math.cos(2 * a + x * 9) + .05 * Math.sin(3 * a)); return [x, y + Math.sin(a) * r * .96 - .018 * (x / .3) ** 2, z + Math.cos(a) * r]; });
      b.paint(wool); b.loft((lod ? [[-.33, .05], [-.32, .10], [.32, .10], [.33, .05]] : [[-.338, .040], [-.345, .072], [-.325, .102], [-.240, .110], [-.175, .096], [-.110, .112], [0, .116], [.110, .112], [.175, .096], [.240, .110], [.325, .100], [.343, .070], [.336, .040]]).map(([x, q]) => roll(x, q)), { colorAt: (i) => (!lod && (i === 3 || i === 9) ? mix(wool, PAL.bone, .45) : null) });
      if (!lod) {
        b.paint(mix(PAL.ochre, PAL.bone, .3)); for (const s of [1, -1]) for (const e of [.030, .056]) b.tube(roll(.337 * s, e).filter((_, i) => i % 2 === 0).map((p) => [p[0] + .009 * s, p[1], p[2]]), .0038, 4); // the rolled layers at the ends
        b.paint(mix(PAL.umber, PAL.ink, .3)); for (const s of [1, -1]) { b.loft([[-.011, .094], [-.011, .108], [.011, .108], [.011, .094]].map(([d, q]) => roll(.175 * s + d, q)), { capStart: false, capEnd: false }); const p = front(.135 * s, 1.44), u = front(.140 * s, 1.545), v = back(-.150 * s, 1.560); b.tube([[.165 * s, 1.250, back(-.165 * s, 1.25)[2] - .004], [.225 * s, 1.300, -.010], [.170 * s, 1.340, front(.170 * s, 1.34)[2] + .010], add(p, [0, 0, .014]), add(u, [0, .008, .018]), [.150 * s, 1.612, -.020], add(v, [0, .012, -.020]), [.172 * s, 1.545, -.300]], .0115, 6); }
      }
      bag(b, D, W, 'R', 1.0, mix(PAL.white, PAL.steel, .3), lod);
    },
    sleeves: { r: 1.27, over: -.045, puffs: .03 }, cuff: mix(PAL.soot, PAL.umber, .25),
    pack: true, collar: { rx: .106, rz: .096, cz: -.010, y: 1.648, rise: .014, a0: .92, sec: [[-.004, -.034], [.001, .024], [.008, .030], [.016, .022], [.038, -.030], [.032, -.038]] },
    hands: [{ col: mix(PAL.ochre, PAL.umber, .55), tip: .60 }, null],
    legs: { r: 1.28, col: mix(PAL.denim, PAL.umber, .25), last: 13 }, knees: [[1, 0, .520, .120, .150, 0, mix(PAL.umber, PAL.soot, .4)], [-1, .004, .505, .110, .120, .15, mix(PAL.camel, PAL.umber, .4)]],
    shoes: [{ col: mix(PAL.umber, PAL.ochre, .25), sole: mix(PAL.ink, PAL.umber, .3), shaft: .245, wide: 1.14 }, { col: mix(PAL.umber, PAL.ochre, .25), sole: mix(PAL.ink, PAL.umber, .3), shaft: .235, wide: 1.14, tape: PAL.soot }],
  },
  {
    skin: mix(PAL.skinB, PAL.rust, .22), hem: .66, throat: 1.46, grow: .020, rag: .004, fold: .013, cloth: mix(PAL.bottle, PAL.umber, .30), lining: mix(PAL.ochre, PAL.umber, .4),
    head: loomHead(37, 'long', .95, { cheek: 1.25, bent: -.003 }, { skin: mix(PAL.skinB, PAL.rust, .22), lip: mix(PAL.skinB, PAL.oxblood, .45), brow: mix(PAL.ochre, PAL.umber, .50), iris: mix(PAL.copper, PAL.steel, .5), beard: .42, red: 1.2 }, false),
    top(b, D, W, H, lod) {
      const c = mix(PAL.ochre, PAL.umber, .48); b.skin = W.only('head'); moustache(b, .046, .034, .0098, c, lod);
      if (!lod) { b.skin = W.hair; for (const s of [1, -1]) [[.060, .175, .062, .026], [.074, .150, .036, .020]].forEach(([x, y, z, w], i) => { b.paint(i ? mix(c, PAL.umber, .3) : c); lock(b, [[x * s * .8, y + .03, z + .01], [(x + .012) * s, y - .030, z], [(x + .010) * s, y - .085, z - .004], [(x - .004) * s, y - .150 - i * .02, z + .012]], w, .007, 6); }); }
      b.skin = W.hood; hoodUp(b, { W: .106, T: .272, rim: .104, back: -.160, col: mix(PAL.bottle, PAL.umber, .30), inside: mix(PAL.ochre, PAL.umber, .55) }, lod);
      // Matted trim round the opening.
      const R = Array.from({ length: lod ? 7 : 19 }, (_, i, a) => { const q = lerp(-.55, PI + .55, i / (lod ? 6 : 18)), s = Math.sin(q); return [spow(Math.cos(q), .86) * .104, .120 + (s < 0 ? s * .25 : .148 * s ** .82), .106 - .012 * Math.max(0, s) - .03 * Math.max(0, -s)]; });
      b.paint(mix(PAL.camel, PAL.umber, .30)); b.tube(R, (t) => .019 + (lod ? 0 : .0045 * Math.sin(t * 46) + .003 * Math.sin(t * 91)), lod ? 5 : 9); if (!lod) { b.paint(mix(PAL.camel, PAL.umber, .55)); b.tube(R.map((p, i) => add(p, [0, 0, .012], 1)).map((p) => [p[0] * 1.05, .120 + (p[1] - .120) * 1.045, p[2] - .016]), (t) => .015 + .005 * Math.cos(t * 58), 7); }
    },
    body(b, D, W, G, front, back, lod) {
      layers(b, front, D, G, lod, [mix(PAL.slate, PAL.ink, .2)]); placket(b, front, G, lod, mix(G.cloth, PAL.ink, .12), -.01);
      pocket(b, front, .152, .905, .185, .175, G.cloth, lod, mix(PAL.bone, PAL.sand, .4)); pocket(b, front, -.156, .900, .185, .180, G.cloth, lod, mix(PAL.red, PAL.umber, .4));
      if (!lod) { pocket(b, front, .125, 1.330, .115, .105, G.cloth, lod); b.paint(PAL.steel, { gloss: .16 }); patch(b, front, densify(square(-.110, 1.300, .150, .042, .5), .03), { off: .006, th: .008, inner: [.5] }); patch(b, front, densify(square(-.112, 1.298, .130, .042, -.55), .03), { off: .0085, th: .008, inner: [.5] }); }
      scarf(b, D, W, front, { y: 1.650, r: .100, t: .034, cz: .012, len: .38, col: mix(PAL.oxblood, PAL.rust, .3), two: 1 }, lod);
      bag(b, D, W, 'L', 1.05, mix(PAL.ochre, PAL.bone, .4), lod);
    },
    sleeves: { r: 1.30, over: .022, puffs: .02 }, collar: null,
    hands: [null, { col: mix(PAL.slate, PAL.navy, .4), tip: .46 }],
    legs: { r: 1.22, col: mix(PAL.granite, PAL.umber, .45), low: mix(PAL.soot, PAL.navy, .3), from: .19 }, knees: [[-1, 0, .515, .110, .135, -.1, mix(PAL.oxblood, PAL.umber, .4)]],
    shoes: [{ col: mix(PAL.bone, PAL.granite, .45), sole: mix(PAL.bone, PAL.sand, .5), wide: 1.12, tape: mix(PAL.steel, PAL.bone, .3) }, { col: PAL.soot, sole: PAL.ink, wide: 1.12 }],
  },
];

/** Puts one look on one skeleton. */
function build(D, K, L, neckRows) {
  let G = null; // the garment is worked out once per look
  return (lod) => {
    distant = lod > 0; const b = new Builder(), W = skins(D);
    if (!G) { G = { coat: coatForm(grown(K, L.grow), { hem: L.hem, hinge: D.hipY, fold: L.fold, rag: L.rag, lean: L.lean || 1.6, sag: L.quilt ? 0 : .0035, quilt: L.quilt || 0, swing: L.swing || .014 }), hem: L.hem, hipY: D.hipY, top: K[K.length - 1][0], throat: L.throat, cloth: L.cloth }; }
    const front = frontOf(G.coat), back = backOf(G.coat);
    b.at({ y: D.headY, z: D.headZ, s: D.headS }, () => { buildHead(b, D, W, L.head, lod); L.top(b, D, W, L.head, lod); });
    b.skin = W.neck; b.paint(mix(L.skin, PAL.umber, .14)); neck(b, lod ? thin(neckRows) : neckRows, lod ? 8 : 20, .0040);
    b.skin = W.coat; coatBody(b, G, lod, L.cloth, L.lining, L.panel || null); L.body(b, D, W, G, front, back, lod);
    b.skin = W.coat; if (L.collar) { b.paint(L.collarCol || mix(L.cloth, PAL.ink, .10)); collarWrap(b, L.collar, lod ? 6 : 15); }
    [1, -1].forEach((s, i) => {
      sleeve(b, D, W, s, lod, { col: L.sleeveCol || L.cloth, cuff: L.cuff || null, ...L.sleeves });
      if (L.elbow && !lod && s > 0) { const p = armAt(D, len(sub(D.elbow, D.shoulder)) + .015).p; b.skin = W.arm(s); b.paint(L.elbow); patch(b, (u, v) => [p[0] - u, p[1] + v, p[2] - .064 * L.sleeves.r * Math.sqrt(Math.max(.05, 1 - (u / (.060 * L.sleeves.r)) ** 2))], densify(square(0, 0, .072, .105, .1), .026), { off: .006, th: .014, inner: [.5] }); }
      buildHand(b, D, W, s, lod, L.skin, L.hands[i], L.hand);
      trousers(b, D, W, s, lod, { ...L.legs, patches: L.knees || [] }); shoe(b, D, W, s, lod, L.shoes[i]);
    });
    return b;
  };
}

// ───────────────────────── twitch: the body ─────────────────────────
// All wire: the head carried a little in front of him, narrow shoulders, big restless hands.
const TK = [
  [.50, .206, .164, -.172, 2.2], [.70, .190, .150, -.158, 2.2], [.90, .168, .131, -.140, 2.2], [1.00, .155, .122, -.129, 2.2], [1.10, .151, .117, -.133, 2.3], [1.22, .163, .110, -.152, 2.4], [1.31, .169, .099, -.162, 2.4],
  [1.365, .167, .088, -.158, 2.4], [1.395, .138, .080, -.146, 2.3], [1.420, .100, .076, -.126, 2.2], [1.442, .073, .073, -.104, 2.1],
];
const TWIT = {
  rootY: .920, spineY: 1.02, chestY: 1.195, neckY: 1.418, neckZ: -.004, headY: 1.476, headZ: .066, headS: .985, eyeZ: .0606, lipW: .0236,
  hipX: .080, hipY: .900, kneeY: .485, ankleY: .086, heel: -.067, ball: .103, legR: .074, calfR: .072,
  shoulder: [.163, 1.372, -.010], elbow: [.212, 1.092, -.016], wrist: [.234, .836, .022], handScale: 1.05, hand: { fat: .93, bone: .85, width: .97 }, bagX: .172, bagY: .890,
  hem: .50, breath: 1.0, breathe: 2.3, blink: 1.9, lid: .02,
};
TWIT.coat = coatForm(TK, { hem: .50, hinge: .90 }); ready(TWIT);
const TWIT_FACE = [
  [0, .058, .0440, .0850, -.060, 1.75], [.012, .064, .0515, .0920, -.070, 1.85], [.028, .074, .0570, .0865, -.078, 1.92], [.045, .086, .0610, .0865, -.084, 1.98], [.070, .100, .0650, .0855, -.091, 2.0], [.095, .114, .0690, .0850, -.096, 2.05],
  [.118, .128, .0700, .0872, -.099, 2.15], [.136, .141, .0710, .0918, -.100, 2.25], [.160, .162, .0740, .0930, -.1005, 2.25], [.185, .185, .0755, .0885, -.099, 2.2], [.205, .205, .0690, .0760, -.090, 2.1], [.222, .222, .0525, .0530, -.066, 2], [.232, .232, .0290, .0270, -.038, 2], [.2355, .2355, .0080, .0050, -.016, 2],
];
const twitHead = (seed, base, age, F, tone, ears) => ownHead(TWIT_FACE, seed, base, age, F, tone, ears);
const NECK_T = [[1.365, .0660, -.010], [1.420, .0585, .002], [1.455, .0545, .014], [1.490, .0530, .029], [1.540, .0525, .042]];

// Three restless men. 0: hood up under a denim jacket three sizes too big. 1: long pale raincoat, hair on end. 2: hat with ear flaps, red body warmer, endless scarf.
const TWIT_LOOKS = [
  {
    skin: mix(PAL.skinB, PAL.sand, .30), hem: .745, throat: 1.235, grow: (y) => .016 - .006 * ss(1.2, 1.4, y), rag: .003, fold: .010, cloth: mix(PAL.denim, PAL.slate, .15), lining: mix(PAL.sand, PAL.umber, .4),
    head: twitHead(5, 'narrow', .15, {}, { skin: mix(PAL.skinB, PAL.sand, .30), lip: mix(PAL.skinB, PAL.oxblood, .40), brow: PAL.hairA, iris: mix(PAL.copper, PAL.bottle, .3), beard: .22, red: .8 }, false),
    top(b, D, W, H, lod) {
      b.skin = W.beard; beard(b, H.form, { top: [[0, .0310], [.30, .0280], [.62, .0120], [.80, .0080]], L: .066, w: .026, thick: .0075, side: .80, col: mix(PAL.hairA, PAL.umber, .4), lean: .006 }, lod);
      b.skin = W.only('head'); moustache(b, .029, .002, .0040, mix(PAL.hairA, PAL.umber, .4), lod);
      if (!lod) { b.paint(PAL.hairA, { gloss: .06 }); for (const [x, z, l] of [[.030, .098, .06], [-.014, .104, .075], [-.048, .088, .055]]) lock(b, [[x, .200, z - .020], [x + .004, .178, z], [x - .003, .178 - l * .6, z + .001], [x - .008, .178 - l, z - .004]], .019, .0045, 5); }
      b.skin = W.hood; hoodUp(b, { W: .090, T: .256, rim: .090, back: -.140, col: mix(PAL.granite, PAL.slate, .35), inside: mix(PAL.slate, PAL.ink, .5) }, lod);
    },
    body(b, D, W, G, front, back, lod) {
      const grey = mix(PAL.granite, PAL.slate, .35); layers(b, front, D, G, lod, [grey]); placket(b, front, G, lod, G.cloth); lapels(b, front, D, G, lod, mix(G.cloth, PAL.bone, .16), .82);
      b.skin = W.neck; b.paint(grey); neckRings(b, lod ? [[1.385, .080], [1.440, .084], [1.470, .070], [1.440, .058]] : [[1.375, .080], [1.405, .088], [1.435, .090], [1.460, .083], [1.472, .074], [1.462, .066], [1.430, .061]], .006, .20, lod ? 8 : 18, { capStart: false, capEnd: false }); b.skin = W.coat;
      if (!lod) { b.paint(PAL.bone); for (const s of [1, -1]) b.tube([[.024 * s, 1.432, .094], [.030 * s, 1.390, front(.030 * s, 1.39)[2] + .022], [.034 * s, 1.340, front(.034 * s, 1.34)[2] + .020], [.031 * s, 1.300 - .03 * s, front(.031 * s, 1.30)[2] + .018]], .0032, 5); } // hood cords, one longer
      pocket(b, front, .090, 1.250, .092, .090, G.cloth, lod, mix(PAL.bone, PAL.sand, .3)); pocket(b, front, -.094, 1.245, .092, .090, G.cloth, lod);
      if (!lod) { b.paint(mix(PAL.camel, PAL.umber, .35)); patch(b, back, densify(square(-.045, 1.08, .120, .105, .1), .034), { off: .0065, th: .010, inner: [.5] }); }
      belt(b, G, front, .930, { r: .0150, col: mix(PAL.red, PAL.oxblood, .5), flat: true, ends: [.30, .17] }, lod); bag(b, D, W, 'R', .80, mix(PAL.white, PAL.steel, .2), lod);
    },
    sleeves: { r: .99, over: .020 }, cuff: mix(PAL.granite, PAL.slate, .35), collar: { rx: .092, rz: .092, cz: -.010, y: 1.418, rise: .010, a0: .70, sec: [[-.004, -.030], [.002, .014], [.008, .020], [.016, .012], [.044, -.030], [.038, -.036]] },
    hands: [{ col: mix(PAL.rust, PAL.umber, .2), tip: .44 }, null], legs: { r: 1.02, col: mix(PAL.soot, PAL.navy, .4), low: mix(PAL.bone, PAL.granite, .5), from: .11 }, knees: [[-1, 0, .505, .090, .115, .1, mix(PAL.camel, PAL.umber, .3)]],
    shoes: [{ col: mix(PAL.bone, PAL.granite, .3), sole: PAL.bone, tape: PAL.steel }, { col: mix(PAL.red, PAL.umber, .4), sole: PAL.bone }],
  },
  {
    skin: mix(PAL.skinA, PAL.umber, .30), hem: .50, throat: 1.18, grow: .008, rag: .011, fold: .017, swing: .022, cloth: mix(PAL.sand, PAL.bone, .30), lining: mix(PAL.slate, PAL.umber, .4), collarCol: mix(PAL.sand, PAL.umber, .22),
    head: twitHead(17, 'lean', .5, { bent: -.003 }, { skin: mix(PAL.skinA, PAL.umber, .30), lip: mix(PAL.skinA, PAL.oxblood, .5), brow: mix(PAL.ink, PAL.hairA, .4), iris: mix(PAL.umber, PAL.ink, .3), beard: .46, red: .6 }, true),
    top(b, D, W, H, lod) {
      b.skin = W.hair; const c = mix(PAL.hairA, PAL.granite, .22); b.paint(c); hairShell(b, H.form, [[0, .186], [.5, .194], [.8, .176], [1.05, .140], [1.25, .110], [1.55, .100], [2.0, .060], [PI, .020]], .012, lod ? 12 : 30, lod ? [.4, 1] : [.05, .22, .45, .68, .88, 1], lod ? 0 : .003);
      // Hair on end: hanks thrown out from the crown, longer at the back, none of them the same.
      const N = lod ? 7 : 26; for (let i = 0; i < N; i++) { const a = i * 2.39996, e = Math.sqrt((i + .5) / N), v = lerp(.232, .120, e * e), bk = .5 - .5 * Math.sin(a), p = H.form(a, v), n = unit([p[0], (p[1] - .125) * .9 + .02, p[2] + .01]); if (Math.sin(a) > .55 && v < .180) continue; const l = (.045 + .040 * bk) * (1 + .3 * Math.sin(i * 5.1)) * (lod ? 1.2 : 1); b.paint(i % 3 ? c : mix(c, PAL.granite, .35)); lock(b, [add(p, n, .002), add(add(p, n, l * .5), [0, .010, 0]), add(add(p, n, l * .9), [.010 * Math.sin(i * 3), .006 - .02 * e, -.018 * bk]), add(add(p, n, l * 1.1), [.022 * Math.sin(i * 3), -.012 - .03 * e, -.034 * bk])], lod ? .060 : .036, .010, lod ? 2 : 5, [0, .10, -.01], .92); }
    },
    body(b, D, W, G, front, back, lod) {
      layers(b, front, D, G, lod, [mix(PAL.oxblood, PAL.umber, .15), mix(PAL.bone, PAL.granite, .3)]); placket(b, front, G, lod, G.cloth, .035); lapels(b, front, D, G, lod, mix(PAL.sand, PAL.umber, .22), .9);
      pocket(b, front, .092, .840, .118, .140, G.cloth, lod, mix(PAL.bottle, PAL.bone, .25)); pocket(b, front, -.096, .830, .118, .145, G.cloth, lod, mix(PAL.bone, PAL.sand, .5));
      b.paint(mix(PAL.sand, PAL.umber, .14)); if (!lod) { patch(b, back, densify([[-.140, 1.366], [.140, 1.366], [.150, 1.250], [.080, 1.205], [-.080, 1.205], [-.150, 1.250]], .045), { off: .0075, th: .012, bevel: .0025, inner: [.62, .28] }); b.paint(PAL.steel, { gloss: .16 }); patch(b, front, densify(square(-.090, 1.050, .115, .034, .7), .03), { off: .0062, th: .008, inner: [.5] }); }
      belt(b, G, front, 1.015, { r: .0060, col: mix(PAL.red, PAL.ochre, .35), ends: [.33, .12] }, lod); bag(b, D, W, 'L', .86, mix(PAL.slate, PAL.ink, .5), lod);
    },
    sleeves: { r: 1.02, over: -.055 }, collar: { rx: .076, rz: .078, cz: .000, y: 1.440, rise: .012, a0: .80, sec: [[-.004, -.036], [.006, .054], [.012, .060], [.018, .050], [.030, -.022], [.024, -.032]] },
    hands: [null, { col: mix(PAL.bone, PAL.sand, .3), tip: .30, wrap: true, only: [] }], legs: { r: 1.0, col: mix(PAL.umber, PAL.slate, .4), low: mix(PAL.umber, PAL.ink, .3), from: .14 }, knees: [[1, 0, .500, .095, .110, -.1, mix(PAL.slate, PAL.bone, .2)]],
    shoes: [{ col: PAL.soot, sole: mix(PAL.umber, PAL.ink, .4), tape: mix(PAL.ochre, PAL.bone, .35) }, { col: PAL.soot, sole: mix(PAL.umber, PAL.ink, .4) }],
  },
  {
    skin: mix(PAL.skinA, PAL.rust, .22), hem: .760, throat: 1.28, grow: (y) => .030 - .012 * ss(1.15, 1.38, y), rag: 0, fold: .006, cloth: mix(PAL.red, PAL.oxblood, .38), lining: PAL.soot, sleeveCol: mix(PAL.cream, PAL.granite, .34),
    head: twitHead(29, 'snub', .7, { cheek: 1.3 }, { skin: mix(PAL.skinA, PAL.rust, .22), lip: mix(PAL.skinA, PAL.oxblood, .45), brow: mix(PAL.rust, PAL.umber, .45), iris: mix(PAL.slate, PAL.copper, .4), beard: .34, red: 1.3 }, false),
    top(b, D, W, H, lod) {
      b.skin = W.only('head'); moustache(b, .036, .012, .0080, mix(PAL.rust, PAL.umber, .40), lod);
      const hide = mix(PAL.umber, PAL.camel, .22), wool = mix(PAL.camel, PAL.bone, .38), n = lod ? 12 : 30;
      b.paint(hide); b.loft((lod ? [0, .5, 1] : [0, .12, .30, .52, .74, .92, 1]).map((u) => overSkull(H.form, n, (d) => lerp(lerp(.150, .100, ss(.6, 1.6, d)), .2350, u), .013 + .012 * Math.sin(PI * Math.min(1, u * 1.05))).map((p) => [p[0], p[1] + .012 * u, p[2]])), { capStart: false }); // crown
      b.paint(wool); const fur = (d, a) => .024 + (lod ? 0 : .0035 * Math.sin(a * 23) + .002 * Math.sin(a * 41)); // turned-up front in matted wool
      b.loft([[.146, .004], [.144, .8], [.168, 1.12], [.196, .95], [.203, .10]].map(([v, k]) => overSkull(H.form, n, (d) => v - .030 * ss(.9, 2.2, d), (d, a) => fur(d, a) * k * lerp(1, .55, ss(1.0, 1.9, d)) + .012 * (k < 1 && k > .5 ? .2 : 0))), { capStart: false, capEnd: false });
      // Two flaps that never got tied; they fly when he turns.
      b.skin = W.hair; for (const s of [1, -1]) { b.paint(wool); b.loft((lod ? [[.150, .044, 1], [.080, .046, 1], [-.010, .012, .6]] : [[.152, .038, .8], [.130, .046, 1], [.095, .049, 1.15], [.060, .047, 1.1], [.025, .038, 1], [-.005, .022, .8], [-.022, .006, .3]]).map(([y, w, t]) => Array.from({ length: lod ? 6 : 12 }, (_, j) => { const a = j / (lod ? 6 : 12) * TAU, o = .092 + .010 * ss(.12, 0, y), q = Math.cos(a); return [s * (o + q * .0125 * t), y, -.008 + Math.sin(a) * w + (lod ? 0 : .0025 * Math.sin(a * 5 + y * 90))]; })), { colorAt: (i, j) => (Math.cos(j / (lod ? 6 : 12) * TAU) > .2 ? hide : null) }); if (!lod) { b.paint(PAL.umber); b.tube([[.100 * s, -.012, -.008], [.103 * s, -.040, -.004], [.100 * s, -.075 - .02 * s, -.010]], .0026, 5); } }
    },
    body(b, D, W, G, front, back, lod) {
      layers(b, front, D, G, lod, [mix(PAL.cream, PAL.granite, .34)]); placket(b, front, G, lod, mix(G.cloth, PAL.ink, .2));
      if (!lod) { b.paint(PAL.steel, { gloss: .16 }); patch(b, front, densify(square(.090, 1.215, .085, .036, .15), .03), { off: .008, th: .012, inner: [.5] }); }
      pocket(b, front, .100, .940, .115, .120, G.cloth, lod, mix(PAL.ochre, PAL.bone, .3)); pocket(b, front, -.104, .935, .115, .120, G.cloth, lod);
      scarf(b, D, W, front, { y: 1.442, r: .074, t: .027, cz: .008, len: .56, col: mix(PAL.bottle, PAL.copper, .35), two: 1 }, lod);
      bag(b, D, W, 'L', .78, mix(PAL.bone, PAL.sand, .3), lod); bag(b, D, W, 'R', .72, mix(PAL.steel, PAL.slate, .4), lod);
    },
    quilt: .014, sleeves: { r: .98, over: .012 }, cuff: mix(PAL.granite, PAL.umber, .3), collar: { rx: .082, rz: .082, cz: -.004, y: 1.420, rise: .012, a0: .86, sec: [[-.004, -.034], [.004, .020], [.012, .024], [.020, .014], [.022, -.026], [.014, -.034]] },
    hands: [{ col: mix(PAL.ochre, PAL.umber, .25), tip: .48 }, { col: mix(PAL.navy, PAL.slate, .3), tip: .40 }], legs: { r: 1.06, col: mix(PAL.slate, PAL.umber, .55) }, knees: [[1, .002, .515, .100, .130, .1, PAL.denim], [-1, 0, .495, .085, .100, -.2, mix(PAL.oxblood, PAL.umber, .4)]],
    shoes: [{ col: mix(PAL.bottle, PAL.soot, .4), sole: PAL.ink, shaft: .185 }, { col: mix(PAL.umber, PAL.rust, .3), sole: PAL.ink, tape: PAL.steel }],
  },
];

// ───────────────────────── looming: how he behaves ─────────────────────────
// He is frightening because he is slow until he is not, because he stops too close, and because he keeps looking.
// Key columns: hip [t, x, height, z, tip, turn, tilt], tor [t, lean, twist, side, curl], look [t, down, left, tilt], face [t, jaw, brow up, brow angry, lids, squint],
// L / R [t, place, shape, nudge], steps [foot 0 left 1 right, from, to, x, z, turn, lift].
const FIN = { flatFeet(D, k0, k1) { return (ph, S) => S.feet.forEach((f, i) => { const k = ss(k0, k1, ph); if (k <= 0) return; const a = pivot(D, -1.12 * k, D.heel); f.pitch = -1.12 * k; f.y = lerp(f.y, a[0], k); f.z += a[1] * k; f.yaw = lerp(f.yaw, i ? -.62 : .40, k); f.toe = 0; }); },
  toesBack(D, k0, k1) { return (ph, S) => S.feet.forEach((f, i) => { const k = ss(k0, k1, ph); f.pitch = lerp(f.pitch, 2.42, k); f.y = lerp(f.y, .135, k); f.toe *= 1 - k; f.yaw = lerp(f.yaw, i ? -.30 : .42, k); }); } }; // heels down, toes to the sky; or on his front, the insteps on the ground
/** Face down, the head turned to one side. */
const PRONE = (D, y, z, foot) => ({ hip: [.02, y, z, 1.50, -.05, 0], tor: [.03, .04, 0, .02], look: [.47, 1.50, 1.44], face: [.10, 0, 0, .92, 0], feet: [[.150, foot, .42], [-.140, foot - .004, -.30]] });
LOOM.stand = { hip: [.022, -.004, 0, .02, .03, .030], tor: [.05, -.03, -.03, .07], look: [.10, 0, .02], face: [.05, 0, .50, .14, .20], shrug: [0, -.008], feet: [[.128, .020, .16], [-.168, -.035, -.30]] };
LOOM.arms = {
  hang: { p: [.352, .978, .075], e: [.5, 0, -1], f: [-.06, -1, .18], n: [-1, 0, -.28], c: 1, h: 'relax' },
  low: { p: [.16, 1.25, .43], e: [.7, -1, -.3], f: [-.10, .14, 1], n: [.05, 1, -.14], c: 0, h: 'cup' },
  demand: { p: [.10, 1.42, .50], e: [.7, -1, -.1], f: [-.06, .28, 1], n: [.05, 1, -.28], c: 0, h: 'flat' },
  face: { p: [.05, 1.50, .57], e: [.8, -1, 0], f: [-.04, .34, 1], n: [.04, 1, -.34], c: 0, h: 'flat' },
  slap: { p: [.03, 1.56, .54], e: [.8, -1, 0], f: [-.02, .52, .86], n: [0, .86, -.52], c: 0, h: 'spread' },
  stop: { p: [.05, 1.46, .53], e: [.9, -.8, 0], f: [0, 1, .12], n: [0, -.12, 1], c: 0, h: 'spread' },
  point: { p: [.09, 1.46, .57], e: [.8, -.8, 0], f: [-.05, .06, 1], n: [-.6, -.8, 0], c: 0, h: 'point' },
  ground: { p: [.15, 1.24, .46], e: [.9, -.4, -.2], f: [-.03, -.80, .60], n: [-.9, -.2, -.3], c: 0, h: 'point' },
  wipe: { p: [-.08, 1.700, .262], e: [1, .15, .35], f: [-1, .06, -.10], n: [0, -.5, .85], c: 1, h: 'loose' },
  wiped: { p: [.17, 1.690, .275], e: [1, .10, .30], f: [-.75, .30, .45], n: [-.3, -.6, .7], c: 1, h: 'loose' },
  chin: { p: [.05, 1.515, .275], e: [.9, -.8, 0], f: [-.20, .95, -.05], n: [0, .05, -1], c: 1, h: 'claw' },
  belt: { p: [.215, 1.135, .275], e: [1, 0, -.5], f: [-.75, -.60, -.05], n: [-.05, 0, -1], c: 1, h: 'grab' },
  palm: { p: [.05, 1.20, .40], e: [.9, -.6, -.2], f: [-.55, .75, .20], n: [-.85, -.25, -.35], c: 1, h: 'flat' },
  cock: { p: [.36, 1.27, .28], e: [.7, .1, -1], f: [-.70, .10, .70], n: [0, -1, 0], c: 1, h: 'fist' },
  hit: { p: [.170, 1.275, .405], e: [1, .1, -.3], f: [-1, .02, .10], n: [0, -1, 0], c: 1, h: 'fist' },
  wide: { p: [.600, 1.24, .26], e: [.3, -.8, -.6], f: [.55, .55, .55], n: [-.45, -.15, .90], c: .6, h: 'spread' },
  chest: { p: [.03, 1.345, .290], e: [.9, -.7, 0], f: [-.92, .30, -.26], n: [0, 0, -1], c: 1, h: 'flat' },
  up: { p: [.46, 1.66, .28], e: [.8, -.6, -.4], f: [.12, .90, .42], n: [-.25, -.40, .90], c: 1, h: 'claw' },
  back: { p: [.42, 1.12, -.20], e: [.4, .2, -1], f: [.05, -.85, -.35], n: [-1, 0, 0], c: 1, h: 'fist' },
  slam: { p: [.33, 1.04, .30], e: [.8, .1, -.8], f: [-.05, -.75, .65], n: [-1, -.1, 0], c: 1, h: 'fist' },
  away: { p: [.34, 1.36, .48], e: [.8, -.6, 0], f: [.25, .10, .95], n: [-.2, -.95, .15], c: 1, h: 'flat' },
  knuck: { p: [.085, 1.28, .315], e: [1, -.5, -.1], f: [-.80, .10, .35], n: [-.35, -.10, -.93], c: 1, h: 'grab' },
  snatch: { p: [.06, 1.10, .60], e: [.8, -.4, -.2], f: [-.05, -.10, 1], n: [-.5, -.85, 0], c: 0, h: 'claw' },
  cover: { p: [.05, 1.795, .245], e: [1, -.25, .70], f: [-.55, .80, -.25], n: [-.10, -.35, -.93], c: 1, h: 'claw' },
  pocket: { p: [.272, 1.050, .070], e: [.8, .1, -1], f: [-.12, -.98, .14], n: [-1, 0, -.15], c: 1, h: 'loose' },
  mouth: { p: [.045, 1.635, .275], e: [1, -.5, .1], f: [-.42, .88, -.12], n: [0, -.1, -1], c: 1, h: 'flat' },
  collar: { p: [.130, 1.475, .262], e: [1, -.6, -.1], f: [-.45, .85, -.15], n: [-.1, 0, -1], c: 1, h: 'grab' },
  nape: { p: [.150, 1.690, -.120], e: [1, .5, -.1], f: [-.90, -.05, -.30], n: [-.25, 0, .97], c: 1, h: 'cup' },
  spine: { p: [.115, 1.130, -.285], e: [1, .1, -.4], f: [-.90, -.40, .05], n: [0, 0, 1], c: 1, h: 'loose' },
  wall: { p: [.478, 1.42, .10], e: [.3, -1, -.4], f: [.08, .97, .16], n: [1, 0, 0], c: 0, h: 'spread' },
  shade: { p: [.150, 1.665, .375], e: [.9, -.7, 0], f: [-.14, .97, .16], n: [-1, 0, -.15], c: 0, h: 'flat' },
  open: { p: [.465, 1.20, .29], e: [.5, -.9, -.4], f: [.42, .05, .90], n: [.05, 1, -.10], c: 1, h: 'flat' },
  lieC: { p: [.405, 1.590, .150], e: [1, -.3, 0], f: [-.20, .95, .05], n: [0, 0, 1], c: 1, h: 'relax' }, lieD: { p: [.410, 1.030, .120], e: [.9, .2, .1], f: [.06, -1, .05], n: [0, 0, 1], c: 1, h: 'relax' },
  lieA: { p: [.545, 1.225, -.178], e: [.9, .3, -.15], f: [.35, -.93, .02], n: [.05, .05, 1], c: 1, h: 'relax' }, lieB: { p: [.110, 1.205, .300], e: [1, -.4, -.2], f: [-.85, -.45, -.10], n: [0, 0, -1], c: 1, h: 'relax' },
};
const LG = { dur: 1.24, stride: 1.48, off: .60, flat: .12, rise: .40, strike: .28, push: .82, lift: .050, track: .098, toeOut: .17, yaw: .080, chest: .060, roll: .052, shift: .042, lean: .060, curl: .080, gaze: .12, knee: .988, float: .12, arm: .20, bend: .05, sling: .040, nod: .014, drop: .012, asym: .16, limp: .22, tilt: .02 };
const LOOM_DOWN = { hip: [.02, -.789, -.56, -1.50, .10, .02], tor: [-.06, .05, .04, -.10], look: [-2.10, .30, .10], face: [.22, 0, 0, .92, 0], feet: [[.150, .290, .16], [-.215, .235, -.30]] };

const LOOM_PRONE = PRONE(LOOM, -.776, .500, -.395);

function loomClips(D) {
  const book = new Map(), a = (C) => { const m = (C.slide || C.turn ? shuffle : act)(D, C); book.set(m, C); return m; }, F = D.stand.feet, home = (f, t0, t1, lift = .05) => [f, t0, t1, ...F[f], lift];
  const DEAD_EYE = [.04, 0, .62, .22, .30];
  const c = {
    // ── at rest
    stand: a({ dur: 5.6, home: true, hip: [[0], [.45, .034, -.007, -.004, .02, .02, .036], [.72, .028, -.005, .002, .02, .035, .032]], look: [[0], [.35, .11, .05, .02], [.70, .12, -.03, .03]], R: [[0, 'hang'], [.5, 'hang', 'loose', [.004, .006, .008]]] }),
    idle2: a({ dur: 7.4, home: true, // the neck is stiff: rolled out one way, then the other; the weight goes across
      hip: [[0], [.18, -.030, -.012, 0, .02, -.03, -.020], [.62, -.040, -.010, 0, .02, -.04, -.030], [.84, .030, -.012, 0, .02, .02, .036]], tor: [[0], [.20, .02, .02, .05, .02], [.38, .00, .04, .05, -.02], [.58, .07, -.05, .06, .10], [.80, .05, -.02, -.05, .06]],
      look: [[0], [.16, .22, .10, .22], [.28, .06, .16, .36], [.36, -.10, .10, .24], [.50, .20, -.06, -.16], [.60, .10, -.12, -.30], [.72, .16, -.04, -.06], [.86, .12, .04, .02]], face: [[0], [.24, .10, 0, .3, .62, .3], [.40, .14, .1, .3, .50, .2], [.60, .08, 0, .4, .60, .3], [.78, .05, 0, .5, .14, .2]],
      shrug: [[0], [.22, .034, -.020], [.36, .006, -.010], [.52, -.018, .036], [.68, -.004, -.004]], R: [[0, 'hang'], [.40, 'hang', 'fist', [.02, .01, 0]], [.52, 'hang', 'spread', [.03, .01, .02]], [.70, 'hang']] }),
    idle3: a({ touch: true, dur: 8.6, home: true, // hitches the belt, then reads the street like a man counting doors
      R: [[0, 'hang'], [.09, 'belt', null, [.05, -.03, .06]], [.14, 'belt'], [.19, 'belt', null, [.01, .035, 0]], [.23, 'belt', null, [0, .015, 0]], [.32, 'hang']], L: [[0, 'hang'], [.10, 'belt', null, [.06, -.03, .06]], [.15, 'belt'], [.20, 'belt', null, [.01, .038, 0]], [.24, 'belt', null, [0, .015, 0]], [.90, 'belt', null, [.01, .008, 0]], [.96, 'belt', null, [.07, -.06, .06]]],
      hip: [[0], [.17, .015, -.03, .015, .05, .03, .02], [.21, .02, .004, -.012, -.02, .03, .03], [.45, .030, -.005, 0, .02, .06, .034], [.75, .010, -.005, 0, .02, -.03, .020]], tor: [[0], [.17, .13, -.03, -.03, .10], [.215, -.02, -.03, -.03, .02], [.48, .03, .14, -.02, .04], [.72, .04, -.16, 0, .05], [.90, .05, -.05, -.03, .07]],
      look: [[0], [.14, .32, .05, .04], [.24, .08, .08, .02], [.40, .05, .70, .05], [.54, .07, .66, .06], [.68, .04, -.72, -.02], [.84, .08, -.66, -.03]], face: [[0], [.40, .05, 0, .55, .28, .55], [.84, .05, 0, .60, .28, .60]] }),
    walk: a({ G: LG, cycles: 2, look: [[0, .13, .02, .02], [.35, .16, -.08, .01], [.70, .11, .10, .03]], R: null }),
    hurry: a({ G: { ...LG, dur: .92, stride: 1.72, reach: .425, off: .56, lean: .135, curl: .10, gaze: .14, arm: .40, bend: .13, chest: .105, yaw: .10, strike: .32, push: .95, lift: .062, hand: 'fist', limp: .10, nod: .022, drop: .016, float: .04, knee: .985 }, cycles: 2, look: [[0, .15, 0, .02], [.5, .17, 0, -.01]], face: [[0, .10, 0, .85, .12, .45]] }),
    /** He has seen you, and from the first step there is no doubt where this is going: level head, still arms, chest first. */
    approach: a({ G: { ...LG, dur: 1.10, stride: 1.62, off: .58, lean: .030, curl: .020, gaze: .17, arm: .10, bend: .08, chest: .045, sling: .055, roll: .060, limp: .14, nod: .006, hand: 'claw', hunch: .010, knee: .986 }, cycles: 2, look: [[0, .17, 0, .03], [.5, .18, 0, .05]], face: [[0, ...DEAD_EYE]], blink: [], tor: [[0, 0, 0, 0, -.02]] }),
    spot: a({ dur: 3.4, once: true, blink: [.12], // he was looking at nothing; the head comes round last, slowly, and then stays
      look: [[0], [.10, .26, -.50, .04], [.24, .30, -.56, .06], [.36, .24, -.44, .02], [.62, .12, .02, -.08], [.84, .14, .02, -.10], [1]], eye: [[0], [.20, .10, 0], [.29, -.22, .50], [.40, -.16, .34], [.60, 0, 0], [1]],
      tor: [[0], [.24, .07, -.12, -.02, .09], [.48, .04, -.06, 0, .06], [.68, .00, .02, 0, -.03], [.86, .02, .01, 0, 0], [1]], face: [[0], [.24, .06, 0, .4, .40, .1], [.32, .05, .5, .1, 0, 0], [.55, .04, 0, .7, .22, .35], [.88, .04, 0, .8, .26, .50], [1]],
      shrug: [[0], [.50, 0, 0], [.70, .020, .020], [.86, .006, .004], [1]], hip: [[0], [.50, .024, -.010, -.01, .02, .0, .03], [.74, .004, 0, .030, .0, 0, .006], [1]], R: [[0, 'hang'], [.55, 'hang'], [.68, 'hang', 'spread', [.02, .01, .02]], [.82, 'hang', 'fist', [.01, .01, .02]], [1, 'hang']] }),
    // ── asking
    beg: a({ dur: 4.6, hand: { side: 'R', y: 1.45, z: .58 }, feet: [[.130, .02, .16], [-.150, .10, -.18]], // the hand is out; it does not shake. He waits longer than is polite
      hip: [[0, .010, -.010, .030, .03, .06, .01], [.55, .016, -.013, .036, .03, .07, .016]], tor: [[0, .07, .10, 0, .06], [.30, .09, .12, .01, .07], [.62, .07, .10, 0, .05]], look: [[0, .15, 0, .02], [.40, .17, 0, .08], [.58, .17, 0, .08], [.75, .15, 0, .0]], face: [[0, ...DEAD_EYE], [.45, .04, .3, .3, .16, .2], [.70, ...DEAD_EYE]], eye: [[0, 0, 0], [.42, 0, 0], [.47, .26, 0], [.56, .26, 0], [.61, 0, 0]],
      R: [[0, 'demand'], [.30, 'demand', null, [0, -.006, .004]], [.46, 'demand', 'cup', [0, .010, .020]], [.54, 'demand', 'flat', [0, .004, .024]], [.80, 'demand']], L: [[0, 'hang'], [.5, 'hang', 'loose', [.01, .01, .02]]] }),
    beg2: a({ dur: 3.6, hand: { side: 'R', y: 1.45, z: .62 }, feet: [[.135, -.06, .20], [-.140, .16, -.10]], // now the fingers ask: twice, impatient, with a hold between
      hip: [[0, .0, -.020, .06, .05, .10, 0], [.20, 0, -.028, .085, .06, .11, 0], [.52, .0, -.022, .065, .05, .10, 0], [.70, 0, -.030, .092, .06, .12, 0]], tor: [[0, .13, .14, .02, .08], [.20, .17, .17, .03, .09], [.52, .13, .14, .02, .08], [.70, .18, .18, .04, .09]],
      look: [[0, .16, 0, .04], [.20, .19, .02, .0], [.50, .15, 0, .06], [.70, .20, -.02, -.02]], face: [[0, .05, 0, .8, .18, .4], [.22, .12, .1, .9, .08, .3], [.50, .04, 0, .7, .24, .5], [.72, .16, .1, 1, .06, .3]],
      R: [[0, 'demand', null, [0, .01, .03]], [.18, 'demand', null, [-.01, .035, .065]], [.24, 'demand', null, [-.01, .015, .055]], [.52, 'demand', null, [0, .01, .03]], [.68, 'demand', null, [-.01, .045, .075]], [.74, 'demand', null, [-.01, .020, .06]]], L: [[0, 'hang', 'fist', [.02, .02, .02]], [.5, 'hang', 'claw', [.03, .03, .04]]],
      mod: (ph, S) => { ripple(S.R, ph, 9, .42 * hill(ph, .10, .16, .34, .40)); ripple(S.R, ph, 9, .52 * hill(ph, .60, .66, .86, .92)); } }),
    beg3: a({ dur: 3.2, hand: { side: 'R', y: 1.55, z: .66 }, feet: [[.140, -.10, .22], [-.130, .24, -.06]], blink: [], // the palm is all you see; behind it he leans in further with every breath
      hip: [[0, -.01, -.040, .13, .08, .14, 0], [.30, -.01, -.055, .165, .10, .15, .01], [.55, -.01, -.044, .14, .08, .14, 0], [.78, -.012, -.060, .175, .10, .16, .01]], tor: [[0, .20, .18, .02, .08], [.30, .25, .21, .04, .09], [.55, .21, .19, .02, .08], [.78, .27, .22, .05, .10]],
      look: [[0, .20, .02, .05], [.30, .24, 0, .10], [.55, .21, .02, .02], [.78, .25, 0, .12]], face: [[0, .10, .2, 1, 0, .3], [.30, .30, .2, 1, 0, .2], [.42, .08, .1, 1, 0, .4], [.78, .36, .3, 1, 0, .2], [.90, .08, .2, 1, 0, .4]],
      R: [[0, 'face'], [.10, 'face', 'spread', [0, .020, .012]], [.16, 'face', 'flat', [0, -.012, .004]], [.52, 'face'], [.60, 'face', 'spread', [0, .028, .020]], [.66, 'face', 'flat', [0, -.014, .008]]], L: [[0, 'wide', null, [-.12, -.10, 0]], [.30, 'wide', 'claw', [-.09, -.07, .03]], [.62, 'wide', null, [-.12, -.10, 0]]],
      mod: (ph, S) => { ripple(S.R, ph, 8, .30 * hill(ph, .22, .28, .42, .48)); ripple(S.R, ph, 8, .36 * hill(ph, .72, .78, .92, .98)); } }),
    block: a({ dur: 4.4, hand: { side: 'L', y: 1.33, z: .40 }, feet: [[.200, .04, .20], [-.200, .04, -.20]], // a wall that moves over: once your way left, once right, never in a hurry
      steps: [[0, .06, .16, .390, .06, .24, .045], [1, .19, .30, -.030, .04, -.16, .045], [1, .52, .63, -.380, .06, -.24, .045], [0, .66, .78, .020, .04, .16, .045], [0, .86, .96, .200, .04, .20, .030], [1, .79, .87, -.200, .04, -.20, .030]],
      hip: [[0, 0, -.045, .02, .03, 0, 0], [.10, -.03, -.055, .02, .03, .06, -.03], [.30, .190, -.040, .03, .03, .05, .02], [.48, .180, -.050, .03, .03, .03, .01], [.56, .200, -.055, .03, .03, -.06, .03], [.76, -.175, -.040, .03, .03, -.05, -.02], [.90, -.05, -.050, .02, .03, 0, -.01]],
      tor: [[0, .06, 0, 0, .02], [.14, .08, .06, -.05, .03], [.30, .03, .02, .04, 0], [.60, .08, -.06, .05, .03], [.78, .03, -.02, -.04, 0]], look: [[0, .15, 0, 0], [.10, .15, .12, .02], [.34, .17, -.12, .06], [.50, .16, -.14, .04], [.58, .15, -.10, -.02], [.80, .17, .12, -.06]], face: [[0, ...DEAD_EYE], [.36, .06, .5, .5, .05, 0], [.55, ...DEAD_EYE], [.82, .06, .5, .5, .05, 0]],
      L: [[0, 'wide', null, [-.14, -.12, 0]], [.20, 'wide', null, [.02, .06, .02]], [.45, 'wide', null, [-.05, 0, 0]], [.75, 'wide', 'claw', [-.20, -.18, .02]]], R: [[0, 'wide', null, [-.16, -.14, 0]], [.25, 'wide', 'claw', [-.22, -.20, .02]], [.70, 'wide', null, [.02, .08, .02]], [.90, 'wide', null, [-.08, -.04, 0]]] }),
    /** Beside you, on your right (you are on his left). He hardly looks where he is going. */
    follow: a({ G: { ...LG, dur: 1.16, stride: 1.42, chest: .03, arm: .16, gaze: .16, lean: .05 }, cycles: 3, look: [[0, .17, .92, .10], [.30, .19, .98, .16], [.46, .14, .30, .04], [.54, .14, .24, .04], [.68, .17, .92, .08], [.86, .21, 1.02, .18]], tor: [[0, .02, .22, -.03, 0], [.5, 0, .12, -.01, 0], [.8, .04, .26, -.05, .01]], face: [[0, .06, .1, .5, .16, .3], [.32, .16, .5, .3, 0, .1], [.50, ...DEAD_EYE], [.86, .20, .4, .6, 0, .2]] }),
    // ── answers
    reject: a({ dur: 2.9, once: true, blink: [.40], // the jaw works, a breath through the nose, a slow no, and he comes down to your height for a moment
      look: [[0], [.12, .18, 0, .02], [.26, .17, -.16, .0], [.38, .17, .15, 0], [.48, .18, -.08, 0], [.66, .26, 0, .14], [.80, .26, 0, .14], [1]], tor: [[0], [.14, -.01, 0, 0, -.02], [.45, .04, 0, 0, .04], [.68, .22, .04, .05, .12], [.80, .21, .04, .05, .12], [1]], hip: [[0], [.14, .02, .002, -.03, -.02, .02, .03], [.68, .02, -.05, .09, .10, .03, .02], [.80, .02, -.048, .088, .10, .03, .02], [1]],
      face: [[0], [.14, .02, 0, .9, .30, .7], [.30, .16, 0, .8, .24, .5], [.36, .03, 0, .8, .24, .5], [.66, .05, 0, 1, .10, .5], [.82, .05, 0, 1, .10, .5], [1]], shrug: [[0], [.14, .032, .030], [.36, -.010, -.012], [.68, .014, .014], [1]], R: [[0, 'hang'], [.20, 'hang', 'spread', [.03, .02, .02]], [.36, 'hang', 'fist', [.01, .02, .02]], [.78, 'hang', 'fist', [.02, .03, .05]], [1, 'hang']], L: [[0, 'hang'], [.40, 'hang', 'claw', [.02, .01, .02]], [1, 'hang']] }),
    rage: a({ dur: 3.4, once: true, hit: .36, // up on both feet, everything comes down at once; the mouth is wide open and nothing comes out
      steps: [[1, .16, .34, -.190, .16, -.20, .24], [0, .52, .64, .175, -.02, .24, .10], home(1, .78, .89), home(0, .89, .98, .03)], hip: [[0], [.12, .03, -.035, -.03, .04, .02, .03], [.26, .070, .000, -.05, -.10, .02, .05], [.36, -.02, -.115, .06, .16, -.02, -.02], [.48, -.02, -.070, .04, .08, 0, 0], [.60, .03, -.090, .03, .10, .05, .02], [.76, 0, -.050, .03, .05, .02, 0], [1]],
      tor: [[0], [.12, .16, 0, 0, .16], [.27, -.17, .06, -.03, -.20], [.36, .36, -.06, .03, .20], [.46, .20, -.10, .02, .08], [.56, .26, .22, -.04, .12], [.66, .22, -.18, .05, .10], [.80, .12, -.05, 0, .10], [1]], look: [[0], [.12, .34, 0, 0], [.27, -.22, 0, .05], [.37, .30, 0, -.05], [.46, .14, .16, .06], [.55, .16, -.20, -.08], [.64, .16, .14, .05], [.78, .24, 0, .08], [1]],
      face: [[0], [.12, .02, 0, 1, .5, 1], [.25, .85, .2, 1, 0, .2], [.40, 1, .1, 1, 0, .4], [.58, .90, .1, 1, 0, .4], [.70, .25, 0, 1, .1, .6], [.86, .30, 0, .8, .2, .4], [1]], shrug: [[0], [.26, .050, .050], [.37, -.030, -.030], [.60, .020, .015], [1]],
      L: [[0, 'hang'], [.12, 'slam', null, [0, .04, -.06]], [.26, 'up', null, [-.06, .12, -.06]], [.36, 'slam'], [.46, 'slam', 'claw', [.06, .12, .02]], [.56, 'up', 'claw', [.06, -.18, .08]], [.68, 'slam', null, [.03, .03, -.02]], [.82, 'hang', 'fist', [.02, .02, .03]], [1, 'hang']], R: [[0, 'hang'], [.13, 'slam', null, [0, .04, -.06]], [.27, 'up', null, [-.06, .14, -.06]], [.365, 'slam'], [.52, 'slam', 'claw', [.05, .08, .02]], [.62, 'up', 'claw', [.05, -.16, .10]], [.73, 'slam', null, [.02, .03, 0]], [.86, 'hang', 'fist', [.02, .02, .03]], [1, 'hang']],
      mod: (ph, S) => { const k = hill(ph, .37, .42, .54, .62); S.look[0] += .03 * k * Math.sin(ph * 190); S.tor[0] += .010 * k * Math.sin(ph * 190 + 1); } }),
    giveUp: a({ touch: 'r', dur: 3.4, once: true, blink: [.50, .56], // throws your whole existence away with one hand
      look: [[0], [.14, .19, 0, .04], [.30, .08, .10, -.06], [.46, .16, .70, .10], [.70, .32, .62, .08], [1]], tor: [[0], [.16, .0, .02, 0, -.02], [.32, .08, -.20, .03, .06], [.48, .06, .20, -.04, .14], [.72, .08, .14, -.03, .16], [1]], hip: [[0], [.32, .02, -.01, .01, .03, -.05, .02], [.52, .035, -.018, -.02, .02, .14, .036], [.78, .03, -.016, 0, .02, .10, .034], [1]],
      R: [[0, 'hang'], [.16, 'low', 'flat', [.02, .08, -.10]], [.28, 'chest', 'flat', [.02, .06, .08]], [.40, 'away'], [.47, 'away', 'loose', [.06, -.12, -.02]], [.66, 'hang', 'loose', [.02, .02, .05]], [1, 'hang']], face: [[0], [.18, .04, .5, 0, .10, .2], [.34, .22, .2, .6, .20, .5], [.46, .06, 0, .3, .45, .2], [.74, .08, .1, 0, .50, 0], [1]], shrug: [[0], [.22, .024, .026], [.46, -.020, -.026], [1]] }),
    leave: a({ G: { ...LG, curl: .13, gaze: .22, arm: .16, lean: .07 }, cycles: 4, look: [[0, .26, 0, .03], [.18, .24, -.04, .02], [.30, .15, -1.12, -.10], [.46, .16, -1.18, -.14], [.60, .27, -.05, .03], [.80, .32, .06, .05]], tor: [[0, 0, 0, 0, 0], [.33, -.02, -.30, .03, -.02], [.46, -.02, -.32, .03, -.02], [.62, .02, 0, 0, .03]], face: [[0, .05, 0, .3, .30, .1], [.36, .05, 0, .9, .16, .6], [.62, .10, 0, .2, .35, 0]] }),
    thanks: a({ touch: 'r', dur: 3.0, once: true, blink: [.42], // the flat of the hand on the heart, once, heavy; the eyes soften and that is somehow worse
      R: [[0, 'hang'], [.20, 'chest', null, [.06, -.02, .09]], [.29, 'chest'], [.38, 'chest', null, [.01, .004, .035]], [.44, 'chest'], [.68, 'chest'], [1, 'hang']], look: [[0], [.24, .12, 0, .04], [.42, .36, .02, .06], [.56, .32, .02, .06], [.70, .10, 0, -.04], [1]], tor: [[0], [.30, .03, .04, 0, .02], [.44, .16, .02, 0, .12], [.58, .14, .02, 0, .12], [.74, .03, 0, 0, .03], [1]], hip: [[0], [.44, .02, -.018, .0, .06, .03, .03], [1]], face: [[0], [.22, .05, .7, -.2, .10, 0], [.46, .05, .5, -.3, .70, .2], [.62, .05, .6, -.3, .40, .2], [.76, .05, .6, -.2, .08, .2], [1]] }),
    flinch: a({ dur: 1.15, once: true, calm: true, blink: [.10], // big men flinch too: only the shoulders and the eyes
      look: [[0], [.12, .24, .24, .10], [.26, .20, .30, .12], [.55, .10, -.10, 0], [1]], tor: [[0], [.12, .16, .16, .06, .16], [.28, .13, .18, .06, .15], [.62, .03, -.04, 0, .06], [1]], hip: [[0], [.13, .03, -.07, -.04, .05, .05, .04], [.30, .03, -.055, -.05, .04, .06, .04], [1]], shrug: [[0], [.11, .055, .060], [.34, .034, .038], [1]], face: [[0], [.10, .30, .4, .6, .9, .8], [.30, .22, .8, .2, 0, 0], [.65, .08, .3, .6, .05, .2], [1]], L: [[0, 'hang'], [.14, 'low', 'claw', [.14, .06, -.12]], [.34, 'low', 'claw', [.14, .02, -.12]], [1, 'hang']], R: [[0, 'hang'], [.14, 'hang', 'claw', [.06, .08, .06]], [1, 'hang']] }),
    cower: a({ touch: true, dur: 3.4, feet: [[.150, -.02, .22], [-.170, .13, -.22]], heel: [[0, .34, .02]], hip: [[0, .0, -.420, -.08, .22, .05, .02], [.5, .006, -.436, -.086, .24, .05, .02]], tor: [[0, .48, .06, .02, .28], [.5, .53, .06, .03, .31]], look: [[0, .72, .08, .05], [.42, .76, .06, .05], [.55, .52, .10, .04], [.62, .52, .10, .04], [.75, .74, .08, .06]], face: [[0, .20, .8, .2, .7, .7], [.55, .25, 1, 0, 0, 0], [.75, .20, .8, .2, .8, .7]], shrug: [[0, .040, .040]], L: [[0, 'cover'], [.5, 'cover', null, [.004, -.008, -.006]]], R: [[0, 'cover', null, [.03, .045, .02]], [.5, 'cover', null, [.034, .036, .012]]], mod: (ph, S) => { S.tor[2] += .006 * Math.sin(TAU * 17 * ph); S.hip[0] += .003 * Math.sin(TAU * 16 * ph); } }),
    flee: a({ G: { ...LG, dur: .80, stride: 2.30, reach: .42, off: .47, flat: .06, rise: .26, strike: .20, push: 1.05, lift: .13, lean: .22, curl: .10, gaze: .10, arm: .62, bend: .22, chest: .16, yaw: .13, roll: .040, track: .070, limp: .08, nod: .030, sling: .03, hand: 'fist', knee: .965, float: 0, drop: .02 }, cycles: 2, look: [[0, .10, 0, 0], [.40, .10, .06, 0], [.62, .06, .60, .06], [.76, .06, .55, .05]], face: [[0, .45, .9, 0, 0, 0]] }),
    fall: a({ touch: true, dur: 2.5, once: true, ends: 'dead', free: true, calm: true, blink: [], // a jolt, two steps to catch himself, the knees go, and the whole height of him comes down
      feet: F, steps: [[1, .10, .22, -.200, -.24, -.32, .06], [0, .24, .36, .150, -.20, .20, .05], [0, .62, .74, .150, .290, .16, .05], [1, .64, .77, -.215, .235, -.30, .05]],
      hip: [[0], [.07, .03, -.03, -.06, -.10, -.10, .02], [.22, -.02, -.07, -.18, -.12, -.06, -.04], [.36, .01, -.11, -.24, -.02, .04, .03], [.48, .02, -.28, -.24, .10, .06, .02], [.60, .02, -.60, -.38, -.16, .08, .02], [.67, .02, -.76, -.48, -.55, .10, .02], [.78, .02, -.789, -.56, -1.30, .10, .02], [.83, .02, -.782, -.56, -1.53, .10, .02], [.88, ...LOOM_DOWN.hip], [1, ...LOOM_DOWN.hip]],
      tor: [[0], [.06, .18, -.24, .04, .24], [.20, .06, -.10, .06, .12], [.36, .22, .06, -.05, .16], [.50, .34, .10, -.03, .24], [.66, .30, .08, .02, .30], [.78, .10, .06, .04, .12], [.84, -.06, .05, .04, .02], [.90, ...LOOM_DOWN.tor], [1, ...LOOM_DOWN.tor]], look: [[0], [.06, -.18, -.10, .10], [.20, .10, .10, .10], [.36, .30, .06, -.05], [.52, .42, .05, .05], [.68, -.20, .10, .08], [.80, -1.45, .16, .10], [.86, -2.18, .22, .10], [.92, ...LOOM_DOWN.look], [1, ...LOOM_DOWN.look]],
      face: [[0], [.06, .60, 1, 0, 0, 0], [.30, .40, .9, 0, .1, 0], [.55, .30, .6, 0, .45, 0], [.80, .35, .1, 0, .80, 0], [.90, ...LOOM_DOWN.face], [1, ...LOOM_DOWN.face]], L: [[0, 'hang'], [.08, 'up', null, [.02, -.20, 0]], [.24, 'wide', null, [0, 0, -.06]], [.44, 'chest', 'claw', [.02, -.06, .04]], [.62, 'low', 'relax', [.16, -.02, -.10]], [.80, 'lieA', null, [0, .06, .08]], [.86, 'lieA'], [1, 'lieA']], R: [[0, 'hang'], [.10, 'chest', 'claw'], [.60, 'chest', 'claw', [0, -.05, .01]], [.80, 'chest', 'relax', [.02, -.08, .03]], [.90, 'lieB'], [1, 'lieB']], mod: FIN.flatFeet(D, .72, .86) }),
    dead: a({ touch: true, dur: 4, still: true, free: true, calm: true, blink: [], feet: LOOM_DOWN.feet, hip: [[0, ...LOOM_DOWN.hip]], tor: [[0, ...LOOM_DOWN.tor]], look: [[0, ...LOOM_DOWN.look]], face: [[0, ...LOOM_DOWN.face]], L: [[0, 'lieA']], R: [[0, 'lieB']], mod: (ph, S) => { S.breath = 0; FIN.flatFeet(D, -2, -1)(ph, S); } }),

    // ── signature
    stare: a({ dur: 7, blink: [.71], home: true, look: [[0], [.12, .16, 0, 0], [.55, .17, 0, .10], [.82, .16, 0, .12]], face: [[0], [.12, ...DEAD_EYE], [.60, .03, 0, .85, .26, .55], [.85, ...DEAD_EYE]], tor: [[0], [.50, .02, 0, .01, .03], [.80, .06, .01, .01, .06]], hip: [[0], [.5, .012, -.004, .014, .02, .01, .016]], R: [[0, 'hang'], [.62, 'hang'], [.68, 'hang', 'fist', [0, .006, .006]], [.86, 'hang', 'claw']] }),
    chestStop: a({ dur: 1.9, once: true, hit: .30, steps: [[1, .02, .24, -.150, .30, -.14, .07], [0, .26, .42, .135, .28, .18, .04], home(1, .66, .80), home(0, .82, .96)], // walks into the space you are standing in and stops with his chest
      hip: [[0], [.14, .02, -.03, .16, .02, .05, .02], [.28, 0, -.025, .315, -.03, .02, -.01], [.38, .0, -.004, .285, -.02, 0, 0], [.62, .0, -.006, .280, -.01, 0, 0], [.82, .01, -.02, .12, .01, .02, .02], [1]], tor: [[0], [.14, .06, .04, -.02, .04], [.28, -.10, 0, 0, -.12], [.35, .02, 0, 0, -.06], [.44, -.05, 0, 0, -.09], [.64, -.04, 0, 0, -.08], [1]], look: [[0], [.16, .16, 0, .02], [.32, .30, 0, 0], [.46, .27, 0, .06], [.66, .28, 0, .08], [1]], face: [[0], [.30, .02, 0, 1, .10, .5], [.66, .02, 0, .9, .20, .5], [1]], shrug: [[0], [.30, .030, .030], [.44, .004, .004], [1]], L: [[0, 'hang'], [.30, 'hang', 'fist', [.05, .03, -.08]], [.42, 'hang', 'fist', [.03, .02, .02]], [.70, 'hang', 'fist', [.03, .02, 0]], [1, 'hang']], R: [[0, 'hang'], [.30, 'hang', 'fist', [.05, .03, -.06]], [.42, 'hang', 'fist', [.03, .02, .03]], [.70, 'hang', 'fist', [.03, .02, 0]], [1, 'hang']] }),
    slapUp: a({ dur: 1.15, once: true, ends: 'beg3', hit: .52, hand: { side: 'R', y: 1.60, z: .62 }, blink: [], steps: [[1, .20, .50, -.130, .24, -.06, .06], [0, .60, .88, .140, -.10, .22, .03]], // the hand drops, winds up behind the hip, and is suddenly all there is
      hip: [[0], [.24, .03, -.035, -.03, .03, -.14, .03], [.52, -.01, -.060, .15, .10, .16, 0], [.66, -.01, -.034, .12, .07, .13, 0], [1, -.01, -.040, .13, .08, .14, 0]], tor: [[0], [.24, .08, -.26, -.04, .10], [.52, .24, .26, .04, .08], [.66, .18, .15, .02, .07], [1, .20, .18, .02, .08]], look: [[0], [.24, .20, 0, .06], [.52, .16, .02, 0], [.70, .21, .02, .06], [1, .20, .02, .05]], face: [[0], [.26, .02, 0, .9, .15, .6], [.50, .30, .3, 1, 0, .1], [1, .10, .2, 1, 0, .3]],
      R: [[0, 'hang'], [.24, 'back', 'loose', [-.02, .06, .04]], [.40, 'low', 'flat', [0, .04, -.02]], [.52, 'slap'], [.60, 'slap', 'spread', [0, -.03, .02]], [.72, 'face', 'spread', [0, .015, .005]], [1, 'face']], L: [[0, 'hang'], [.40, 'hang', 'claw', [.06, .06, -.02]], [1, 'wide', null, [-.12, -.10, 0]]], shrug: [[0], [.24, 0, .020], [.54, 0, -.014], [1, 0, 0]] }),
    leanIn: a({ touch: 'l', dur: 1.9, once: true, ends: 'loomOver', blink: [.20], steps: [[1, .10, .40, -.170, .26, -.14, .05]], // comes down to your eye level as if you were a child
      hip: [[0], [.20, .03, .0, -.03, -.03, .02, .03], [.62, 0, -.105, .10, .22, .02, 0], [.80, 0, -.098, .09, .20, .02, 0], [1, 0, -.100, .095, .21, .02, 0]], tor: [[0], [.18, -.02, 0, 0, -.02], [.62, .36, .02, .03, .17], [.80, .33, .02, .03, .15], [1, .34, .02, .03, .16]], look: [[0], [.18, .18, 0, .02], [.60, .02, 0, -.02], [.80, .03, 0, .06], [1, .03, 0, .06]], face: [[0], [.20, .05, 0, .6, .2, .3], [.60, .05, .4, .4, .05, .1], [1, .05, .1, .6, .10, .3]], L: [[0, 'hang'], [.60, 'belt', null, [.14, -.05, -.02]], [1, 'belt', null, [.14, -.05, -.02]]], R: [[0, 'hang'], [.55, 'hang', 'loose', [-.02, .02, .10]], [1, 'hang', 'loose', [-.02, .02, .10]]] }),
    loomOver: a({ touch: 'l', dur: 5.2, blink: [.30], feet: [F[0], [-.170, .26, -.14]], hip: [[0, 0, -.100, .095, .21, .02, 0], [.40, .010, -.112, .105, .22, .03, .01], [.75, -.012, -.108, .100, .22, 0, -.01]], tor: [[0, .34, .02, .03, .16], [.35, .38, .06, .06, .17], [.70, .37, -.06, -.04, .17]], look: [[0, .03, 0, .06], [.18, .04, .04, .22], [.40, .04, .05, .26], [.62, .02, -.06, -.12], [.80, .03, -.06, -.14]], eye: [[0, 0, 0], [.22, .28, 0], [.32, .28, .05], [.40, 0, 0], [.80, 0, 0]], face: [[0, .05, .1, .6, .10, .3], [.25, .05, .6, .1, .10, .1], [.55, .12, 0, .8, .12, .5], [.66, .03, 0, .8, .20, .6]], L: [[0, 'belt', null, [.14, -.05, -.02]]], R: [[0, 'hang', 'loose', [-.02, .02, .10]], [.5, 'hang', 'claw', [-.02, .03, .12]]] }),
    punchPalm: a({ touch: true, dur: 3.0, hit: .23, blink: [.80], home: true, // slow, twice, looking at you, not at his hands
      L: [[0, 'hang'], [.10, 'palm', null, [.02, -.03, -.02]], [.21, 'palm'], [.245, 'palm', null, [.035, -.006, -.004]], [.32, 'palm'], [.51, 'palm'], [.545, 'palm', null, [.045, -.008, -.004]], [.64, 'palm'], [.80, 'palm', 'relax', [.10, -.08, -.03]], [.96, 'hang']], R: [[0, 'hang'], [.13, 'cock'], [.18, 'cock', null, [.03, .01, -.03]], [.23, 'hit'], [.27, 'hit', null, [-.02, 0, 0]], [.42, 'cock', null, [-.04, 0, .02]], [.47, 'cock', null, [.05, .02, -.05]], [.53, 'hit', null, [-.008, 0, 0]], [.57, 'hit', null, [-.028, 0, 0]], [.72, 'hit', 'grab', [-.020, 0, 0]], [.86, 'hang', 'fist', [.02, .04, .08]], [.97, 'hang']],
      tor: [[0], [.17, .05, -.16, 0, .04], [.235, .09, .04, .01, .07], [.45, .04, -.20, 0, .03], [.535, .11, .07, .02, .08], [.75, .06, 0, 0, .06]], look: [[0], [.10, .16, 0, .03], [.235, .20, 0, .03], [.30, .16, 0, .04], [.535, .21, 0, .07], [.62, .17, 0, .08], [.80, .15, 0, .05]], face: [[0], [.12, ...DEAD_EYE], [.235, .02, 0, 1, .22, .6], [.55, .02, 0, 1, .24, .7], [.85, ...DEAD_EYE]], shrug: [[0], [.235, -.012, .012], [.40, .006, .012], [.535, -.014, .016], [.8, 0, 0]] }),
    kickBin: a({ dur: 2.3, once: true, hit: .375, steps: [[1, .20, .36, -.120, .56, -.04, .20], [1, .375, .56, -.180, .10, -.24, .08], home(1, .74, .88, .03)], // aim .74 m ahead, right foot. He never takes his eyes off you
        mod: (ph, S) => { const k = ss(.25, .345, ph) * ss(.50, .385, ph); S.feet[1].y += .24 * k; S.feet[1].pitch -= .30 * k; }, // the blow lands at shin height, toes up; without this the foot is back on the ground when it hits
      hip: [[0], [.18, .075, -.045, -.05, .02, -.12, .04], [.28, .095, -.030, -.01, -.06, .04, .06], [.36, .085, -.040, .05, -.15, .18, .05], [.42, .075, -.045, .02, -.08, .14, .04], [.58, .02, -.050, .02, .05, .04, .02], [1]], tor: [[0], [.18, .12, -.10, -.05, .10], [.36, .10, -.14, -.08, .06], [.44, .02, -.08, -.04, .02], [.60, .12, .02, 0, .10], [1]], look: [[0], [.12, .40, -.05, 0], [.22, .20, 0, .02], [.38, .14, 0, .06], [.62, .17, 0, .10], [.80, .17, 0, .08], [1]], face: [[0], [.24, .02, 0, 1, .10, .5], [.37, .40, 0, 1, 0, .5], [.52, .10, 0, .9, .14, .5], [.80, ...DEAD_EYE], [1]], L: [[0, 'hang'], [.22, 'wide', 'claw', [-.16, -.10, -.04]], [.37, 'wide', 'claw', [-.06, -.02, .06]], [.60, 'hang', 'fist', [.05, .04, .04]], [1, 'hang']], R: [[0, 'hang'], [.24, 'hang', 'fist', [.06, .05, .14]], [.37, 'back', null, [.02, 0, 0]], [.58, 'hang', 'fist', [.03, .03, .04]], [1, 'hang']] }),
    lunge: a({ dur: 2.2, once: true, hit: .30, calm: true, blink: [], hand: { side: 'both', y: 1.52, z: .75 }, // a dead stop, half a metre in a blink, a dead stop again; then he straightens as if nothing happened
      steps: [[1, .20, .29, -.150, .46, -.10, .10], [0, .285, .37, .150, .12, .24, .03], home(1, .70, .84), home(0, .86, .97, .03)], hip: [[0], [.17, .025, -.050, -.07, .02, .03, .03], [.21, .02, -.060, -.04, .06, .02, .02], [.295, 0, -.120, .315, .14, 0, 0], [.34, 0, -.100, .285, .11, 0, 0], [.56, 0, -.095, .280, .10, 0, 0], [.74, 0, -.03, .20, .02, 0, 0], [1]], tor: [[0], [.18, .02, 0, 0, .04], [.295, .30, 0, 0, .10], [.34, .20, 0, 0, .05], [.56, .22, 0, 0, .06], [.76, -.02, 0, 0, -.03], [1]], look: [[0], [.17, .22, 0, .04], [.30, .06, 0, 0], [.36, .16, 0, 0], [.56, .15, 0, .10], [.76, .22, 0, .04], [1]],
      face: [[0], [.18, .03, 0, .7, .24, .5], [.30, .70, .5, 1, 0, 0], [.56, .55, .4, 1, 0, 0], [.72, .06, .5, .3, .10, .2], [1]], L: [[0, 'hang'], [.20, 'hang', 'claw', [.03, .06, -.06]], [.295, 'stop', 'claw', [.20, -.02, .24]], [.34, 'stop', 'claw', [.20, -.04, .19]], [.56, 'stop', 'claw', [.20, -.04, .20]], [.74, 'hang', 'loose', [.03, .04, .08]], [1, 'hang']], R: [[0, 'hang'], [.20, 'hang', 'claw', [.03, .06, -.06]], [.30, 'stop', 'claw', [.20, .04, .25]], [.345, 'stop', 'claw', [.20, .02, .20]], [.56, 'stop', 'claw', [.20, .02, .21]], [.76, 'hang', 'loose', [.03, .04, .08]], [1, 'hang']] }),
    wipe: a({ touch: 'r', dur: 2.8, once: true, blink: [.66], // the whole forearm, across, without looking away
      R: [[0, 'hang'], [.20, 'wiped', null, [.02, -.05, .02]], [.28, 'wipe'], [.34, 'wipe', null, [.01, .004, .004]], [.52, 'wiped'], [.60, 'wiped', 'relax', [.08, -.08, .06]], [.78, 'hang', 'relax', [.02, .01, .04]], [1, 'hang']], look: [[0], [.26, .13, -.12, -.05], [.38, .14, -.10, -.03], [.54, .15, .16, .07], [.68, .16, .02, .03], [1]], eye: [[0], [.26, 0, .12], [.52, 0, -.16], [.70, 0, 0], [1]], tor: [[0], [.26, .06, .05, .04, .07], [.52, .04, -.12, -.02, .05], [1]], face: [[0], [.26, .02, 0, .6, .30, .4], [.52, .10, 0, .7, .20, .4], [.60, .34, .1, .5, .10, .2], [.70, .04, 0, .6, .16, .3], [1]], shrug: [[0], [.30, 0, .018], [.60, 0, .004], [1]] }),
    /** Walks backwards in front of you, in step with you, the hand never further than your face. Travel is backwards: stride is negative. */
    backwards: a({ G: { ...LG, dur: 1.06, stride: 1.02, off: .62, strike: .10, push: .50, lift: .045, lean: .02, curl: .05, arm: .10, gaze: .18, chest: .035, yaw: .05, limp: .10, nod: .008, knee: .978, track: .115 }, back: true, cycles: 3, hand: { side: 'R', y: 1.48, z: .60 }, tor: [[0, .05, .12, .01, .02], [.5, .09, .15, .03, .03]], look: [[0, .18, 0, .02], [.30, .20, 0, .09], [.52, .16, .62, .06], [.58, .16, .62, .06], [.70, .19, 0, -.02]], face: [[0, .05, 0, .8, .10, .4], [.36, .20, .4, .8, 0, .2], [.62, ...DEAD_EYE]],
      R: [[0, 'demand', null, [-.02, .03, .03]], [.22, 'demand', 'spread', [-.02, .06, .06]], [.28, 'demand', null, [-.02, .035, .04]], [.66, 'demand', null, [-.02, .03, .03]]], mod: (ph, S) => ripple(S.R, ph, 9, .40 * hill(ph, .72, .78, .92, .98)) }),
    beckon: a({ dur: 2.6, hand: { side: 'R', y: 1.45, z: .60 }, feet: [[.130, .02, .16], [-.150, .10, -.18]], hip: [[0, .010, -.010, .030, .03, .06, .01], [.5, .016, -.014, .046, .03, .08, .016]], tor: [[0, .07, .10, 0, .06], [.25, .10, .13, .01, .07], [.75, .09, .12, .02, .07]], look: [[0, .15, 0, .02], [.30, .10, 0, .05], [.42, .20, 0, .05], [.80, .16, 0, .02]], face: [[0, .05, 0, .7, .15, .4], [.34, .05, .7, .2, 0, .1], [.7, .05, 0, .8, .2, .5]], // all four fingers, folding one after the other
      R: [[0, 'demand', 'flat', [0, .01, .02]], [.5, 'demand', 'cup', [0, .03, .03]]], mod: (ph, S) => ripple(S.R, ph, 3, .85) }),
    rubFingers: a({ dur: 2.4, hand: { side: 'R', y: 1.50, z: .60 }, feet: [[.130, .02, .16], [-.150, .10, -.18]], hip: [[0, .010, -.012, .040, .03, .08, .01]], tor: [[0, .10, .12, .02, .07], [.5, .12, .13, .03, .08]], look: [[0, .16, 0, .08], [.5, .18, 0, .14]], face: [[0, .04, .5, .3, .14, .3], [.5, .04, .2, .6, .24, .5]], // thumb over fingertips, right under your nose
      R: [[0, 'demand', 'pinch', [-.02, .06, .04]], [.5, 'demand', 'pinch', [-.02, .068, .052]]], mod: (ph, S) => { const s = Math.sin(TAU * 7 * ph), q = Math.cos(TAU * 7 * ph); S.R[13] += .05 * s; S.R[14] += .05 * s; S.R[17] += .11 * s; S.R[18] += .09 * q; S.R[19] -= .10 * s; } }),
    barge: a({ dur: 2.0, once: true, hit: .40, steps: [[0, .10, .30, .180, .30, -.22, .05], [1, .30, .46, -.120, .40, -.30, .04], [1, .62, .76, ...F[1], .05], [0, .78, .94, ...F[0], .05]], // the left shoulder goes first and does not wait for you to move; he stops short
      hip: [[0], [.14, -.03, -.03, .02, .03, -.10, -.02], [.40, .05, -.050, .300, .08, -.34, .03], [.48, .04, -.040, .285, .05, -.28, .02], [.60, .03, -.030, .27, .03, -.18, .01], [.80, .02, -.02, .10, .02, -.04, .03], [1]], tor: [[0], [.16, .04, .10, .04, .06], [.40, .17, -.28, -.09, .12], [.50, .10, -.20, -.05, .08], [.64, .05, -.06, -.02, .06], [1]], look: [[0], [.16, .14, .10, .02], [.40, .22, .16, -.08], [.60, .22, .10, -.10], [.80, .17, .03, -.02], [1]], face: [[0], [.36, .03, 0, 1, .12, .7], [.62, .03, 0, .8, .22, .5], [1]], shrug: [[0], [.40, .055, -.010], [.54, .020, 0], [1]], L: [[0, 'hang'], [.40, 'hang', 'fist', [.02, .05, .12]], [.60, 'hang', 'fist', [.02, .03, .06]], [1, 'hang']], R: [[0, 'hang'], [.40, 'hang', 'fist', [.05, .04, -.10]], [1, 'hang']] }),
    snatch: a({ dur: 1.6, once: true, hit: .30, hand: { side: 'R', y: 1.09, z: .80 }, blink: [.62], steps: [[1, .14, .30, -.140, .22, -.10, .04], home(1, .62, .84)], // a grab at your pocket that closes on air; he shows you the empty hand
      hip: [[0], [.16, .03, -.02, -.02, .02, -.08, .03], [.30, 0, -.080, .19, .13, .18, .01], [.42, .01, -.050, .12, .06, .10, .01], [.66, .02, -.02, .06, .02, .05, .02], [1]], tor: [[0], [.16, .05, -.12, -.02, .06], [.30, .26, .24, .06, .10], [.44, .12, .12, .02, .05], [1]], look: [[0], [.18, .40, -.04, .02], [.32, .46, -.05, .02], [.46, .14, 0, .06], [.70, .17, 0, .14], [1]], eye: [[0], [.12, .30, -.06], [.30, .20, 0], [.46, 0, 0], [1]], face: [[0], [.30, .16, 0, .9, 0, .3], [.52, .06, .7, 0, .05, .1], [.74, .05, .4, .4, .2, .4], [1]],
      R: [[0, 'hang'], [.18, 'hang', 'spread', [.02, .10, .02]], [.29, 'snatch', null, [0, 0, .09]], [.35, 'snatch', 'fist', [.02, .03, .05]], [.52, 'demand', 'fist', [.02, -.06, -.08]], [.60, 'demand', 'spread', [0, .0, -.05]], [.74, 'demand', 'flat', [0, -.02, -.06]], [1, 'hang']] }),
    knuckles: a({ touch: true, dur: 3.2, once: true, blink: [.86], look: [[0], [.14, .18, 0, .02], [.40, .17, 0, .14], [.56, .17, 0, -.10], [.80, .16, 0, .03], [1]], tor: [[0], [.20, .04, 0, 0, .05], [.38, .03, .05, .03, .02], [.56, .03, -.05, -.02, .02], [1]], face: [[0], [.18, ...DEAD_EYE], [.38, .03, 0, .9, .34, .7], [.56, .03, 0, .9, .34, .7], [.80, ...DEAD_EYE], [1]], shrug: [[0], [.38, .034, .014], [.47, .006, .006], [.56, .014, .036], [.72, 0, 0], [1]], // one hand folds the other shut; the head tips with each crack
      L: [[0, 'hang'], [.20, 'knuck', 'grab', [.01, 0, .03]], [.30, 'knuck', 'grab', [-.012, .010, 0]], [.38, 'knuck', 'fist', [-.018, .014, -.02]], [.48, 'knuck', 'fist', [0, -.004, -.010]], [.56, 'knuck', 'fist', [-.010, -.012, .012]], [.70, 'knuck', 'relax', [.05, -.04, .03]], [1, 'hang']], R: [[0, 'hang'], [.20, 'knuck', 'fist', [.01, 0, -.02]], [.30, 'knuck', 'fist', [-.012, -.010, -.035]], [.38, 'knuck', 'fist', [-.018, -.012, -.015]], [.48, 'knuck', 'grab', [0, .006, .035]], [.56, 'knuck', 'grab', [-.018, .012, .010]], [.70, 'knuck', 'relax', [.05, -.04, 0]], [1, 'hang']] }),
  };
  // ── other takes of the same things, so that he never does one twice the same way
  const again = (name, more) => a({ fps: 18, ...book.get(c[name]), as: name, ...more }), flipped = (name, more) => mirror(c[name], { as: c[name].as || name, ...more });
  const REST = [[0], [.45, -.030, -.008, .004, .02, -.03, -.034], [.75, -.024, -.006, 0, .02, -.02, -.030]];
  Object.assign(c, {
    stand2: a({ as: 'stand', dur: 6.6, fps: 16, home: true, hip: REST, look: [[0], [.18, .20, .16, .03], [.34, .08, .34, .06], [.58, .06, -.30, -.04], [.80, .16, -.10, 0]], tor: [[0], [.36, .03, .05, .04, .05], [.60, .06, -.08, .03, .09]], face: [[0], [.40, .05, .1, .3, .20, .3], [.60, .05, 0, .5, .18, .3]], L: [[0, 'hang'], [.40, 'hang', 'loose', [0, .008, .012]], [.70, 'hang', 'fist', [.006, .008, 0]]] }),
    idle4: a({ dur: 8.2, fps: 16, home: true, touch: true, // both hands in the coat; he rocks on his soles and reads the signs over the roofs
      L: [[0, 'hang'], [.09, 'pocket', null, [.06, .05, .05]], [.15, 'pocket'], [.50, 'pocket', null, [.004, -.008, .004]], [.84, 'pocket'], [.90, 'pocket', null, [.06, .04, .05]], [.97, 'hang']], R: [[0, 'hang'], [.12, 'pocket', null, [.06, .05, .05]], [.18, 'pocket'], [.55, 'pocket', null, [.004, -.008, .004]], [.87, 'pocket'], [.93, 'pocket', null, [.06, .04, .05]], [.985, 'hang']],
      hip: [[0], [.24, 0, -.006, .020, .02, 0, 0], [.33, 0, -.004, -.014, .02, 0, 0], [.43, 0, -.006, .020, .02, 0, 0], [.54, 0, -.004, -.012, .02, 0, 0], [.80, .026, -.008, 0, .02, .02, .034]], tor: [[0], [.24, .02, 0, 0, .04], [.34, -.02, .05, 0, 0], [.55, -.02, -.06, 0, 0], [.80, .05, 0, -.03, .07]],
      look: [[0], [.18, -.06, .10, .04], [.34, -.32, .26, .10], [.50, -.34, -.18, -.06], [.64, -.08, -.50, -.08], [.82, .12, -.06, .02]], face: [[0], [.34, .16, .4, 0, .10, .3], [.52, .12, .3, .1, .14, .4], [.70, .05, 0, .5, .20, .4]], shrug: [[0], [.24, .014, .014], [.60, .010, .010], [.85, .004, .004]] }),
    idle5: a({ dur: 7.0, fps: 16, home: true, touch: 'r', // an old back: fist into it, a stretch, a breath
      R: [[0, 'hang'], [.12, 'back', 'loose', [.02, -.02, -.02]], [.20, 'spine'], [.42, 'spine', null, [0, .02, .006]], [.60, 'spine', null, [0, -.01, 0]], [.72, 'back', 'loose', [.03, -.03, 0]], [.84, 'hang']], L: [[0, 'hang'], [.30, 'hang', 'spread', [.03, .01, -.04]], [.60, 'hang', 'fist', [.01, .01, 0]], [.80, 'hang']],
      hip: [[0], [.18, .02, -.012, .030, .0, .05, .03], [.38, .0, -.010, .058, -.08, .02, 0], [.56, -.02, -.012, .044, -.05, -.04, -.02], [.78, .02, -.006, 0, .02, .02, .03]], tor: [[0], [.18, .10, .08, .03, .09], [.38, -.14, .04, .05, -.12], [.56, -.09, -.06, -.06, -.08], [.78, .06, 0, -.02, .08]], look: [[0], [.16, .24, .08, .06], [.36, -.26, .06, .08], [.56, -.18, -.10, -.14], [.70, .14, -.04, 0]], face: [[0], [.34, .30, .2, .5, .72, .8], [.56, .16, .1, .4, .66, .6], [.70, .08, .1, .1, .20, 0]] }),
    yawn: a({ dur: 4.2, fps: 18, once: true, touch: 'r', blink: [.86], // it comes over him in the middle of being dangerous
      R: [[0, 'hang'], [.20, 'low', 'relax', [.10, .06, -.12]], [.30, 'mouth', 'loose', [.02, -.03, .05]], [.40, 'mouth'], [.56, 'mouth', null, [.004, .006, .004]], [.70, 'chin', 'relax', [.06, -.10, .04]], [.88, 'hang'], [1, 'hang']], tor: [[0], [.28, -.04, .02, 0, -.08], [.50, -.10, .03, .02, -.13], [.66, .08, 0, 0, .10], [1]], look: [[0], [.26, .02, .04, .02], [.48, -.16, .06, .06], [.66, .20, 0, .02], [.80, .14, -.04, 0], [1]], face: [[0], [.24, .25, .1, .2, .30, .2], [.40, .85, .5, .2, .80, .7], [.54, .90, .5, .3, .90, .9], [.66, .15, .1, .1, .60, .3], [.78, .05, 0, .3, .24, .2], [1]], shrug: [[0], [.48, .030, .036], [.68, -.008, -.010], [1]], L: [[0, 'hang'], [.46, 'hang', 'spread', [.04, .02, -.04]], [.68, 'hang'], [1, 'hang']] }),
    cold: a({ dur: 4.4, fps: 18, once: true, touch: true, // the wind finds the gap; both hands pull the collar together
      L: [[0, 'hang'], [.16, 'collar', null, [.03, -.05, .05]], [.23, 'collar'], [.32, 'collar', null, [-.022, .022, -.004]], [.62, 'collar', null, [-.018, .016, 0]], [.74, 'collar', null, [.04, -.09, .05]], [.90, 'hang'], [1, 'hang']], R: [[0, 'hang'], [.14, 'collar', null, [.03, -.05, .05]], [.22, 'collar', null, [0, -.03, .006]], [.32, 'collar', null, [-.022, -.006, .010]], [.60, 'collar', null, [-.018, -.012, .012]], [.72, 'collar', null, [.04, -.10, .05]], [.88, 'hang'], [1, 'hang']],
      shrug: [[0], [.30, .040, .040], [.62, .034, .036], [.78, 0, 0], [1]], tor: [[0], [.30, .12, .03, 0, .15], [.60, .13, -.05, 0, .15], [.80, .05, 0, 0, .07], [1]], look: [[0], [.18, .30, 0, .02], [.40, .18, .40, .08], [.58, .20, -.34, -.04], [.76, .12, -.05, 0], [1]], face: [[0], [.30, .02, 0, .6, .40, .8], [.60, .02, 0, .6, .34, .7], [.80, .05, 0, .4, .16, .3], [1]] }),
    glanceBack: a({ dur: 3.2, fps: 18, once: true, blink: [.20, .78], look: [[0], [.12, .14, -.16, 0], [.30, .10, 1.02, .08], [.46, .08, 1.12, .10], [.60, .12, 1.00, .04], [.80, .14, .06, 0], [1]], tor: [[0], [.32, .03, .34, -.02, .04], [.56, .03, .36, -.02, .05], [.82, .05, 0, 0, .07], [1]], hip: [[0], [.34, .034, -.008, -.004, .02, .16, .034], [.58, .034, -.008, -.004, .02, .17, .034], [1]], face: [[0], [.34, .05, .3, .3, .06, .1], [.60, .05, 0, .7, .24, .6], [1]], R: [[0, 'hang'], [.40, 'hang', 'claw', [.02, .02, .04]], [1, 'hang']] }),
    wallLean: a({ dur: 9, fps: 14, wall: .52, touch: true, feet: [[.150, .060, .20], [-.140, -.010, -.24]], // the wall carries the weight for a while
      hip: [[0, .010, -.030, -.236, -.10, .02, .02], [.5, -.004, -.032, -.238, -.10, -.02, .01]], tor: [[0, -.02, -.02, 0, .05], [.35, -.01, .04, .01, .04], [.70, -.02, -.04, -.01, .06]], look: [[0, .10, .10, .04], [.16, .08, .62, .06], [.34, .10, .58, .08], [.50, .22, .06, .02], [.66, .06, -.66, -.06], [.86, .10, -.60, -.05]], face: [[0, .05, 0, .4, .26, .3], [.34, .05, 0, .5, .20, .5], [.5, .05, 0, .2, .55, .1], [.68, .05, .1, .4, .20, .4]],
      L: [[0, 'pocket'], [.5, 'pocket', null, [.003, -.006, .003]]], R: [[0, 'hang', null, [.02, .02, .07]], [.45, 'hang', 'loose', [.02, .025, .08]]] }),
    wallHand: a({ dur: 7, fps: 14, wall: .52, side: 'l', touch: 'l', // one palm flat on the wall, his weight behind it, watching the street go by
      hip: [[0, .060, -.012, .0, .03, .02, .05], [.5, .066, -.016, .006, .03, -.02, .054]], tor: [[0, .08, -.04, -.10, .08], [.45, .10, .02, -.11, .10], [.75, .07, -.08, -.10, .07]], look: [[0, .10, -.12, .06], [.22, .12, -.60, .02], [.44, .10, -.54, .04], [.62, .16, .30, .10], [.80, .12, .10, .08]], face: [[0, .05, 0, .5, .20, .3], [.30, .05, 0, .6, .24, .6], [.66, .05, .1, .3, .30, .1]], L: [[0, 'wall'], [.5, 'wall', null, [0, .004, .004]]], R: [[0, 'hang'], [.4, 'hang', 'fist', [.01, .01, .02]]] }),
    window: a({ dur: 6.4, fps: 14, touch: 'r', // close to the glass, a hand against the glare
      hip: [[0, .01, -.020, -.030, .06, 0, .02], [.5, .016, -.024, -.024, .07, .02, .024]], tor: [[0, .13, .02, 0, .07], [.4, .15, -.03, 0, .09], [.7, .14, .06, 0, .08]], look: [[0, .20, 0, .04], [.20, .32, .16, .06], [.42, .30, -.18, .0], [.62, .10, .10, .08], [.82, .24, -.06, .02]], face: [[0, .06, .2, .3, .10, .4], [.45, .10, .4, 0, .06, .2], [.70, .05, .1, .3, .14, .5]], R: [[0, 'shade'], [.5, 'shade', null, [.004, .008, 0]]], L: [[0, 'hang'], [.5, 'hang', 'loose', [.01, .01, .03]]] }),
    // on his way
    walk2: a({ G: { ...LG, dur: 1.36, stride: 1.40, roll: .064, sling: .055, arm: .16, curl: .10, gaze: .18, limp: .12, asym: -.1 }, as: 'walk', touch: 'l', cycles: 3, fps: 20, L: [[0, 'pocket'], [.5, 'pocket', null, [.004, -.006, .004]]], look: [[0, .20, .04, .02], [.30, .14, .46, .06], [.44, .16, .40, .04], [.62, .24, -.05, 0], [.84, .18, -.22, -.02]] }),
    walk3: a({ G: { ...LG, dur: 1.18, stride: 1.52, lean: .085, curl: .10, arm: .27, chest: .08, limp: .05, asym: .05, gaze: .10, nod: .018 }, as: 'walk', cycles: 3, fps: 20, look: [[0, .10, -.05, 0], [.24, .08, -.42, -.05], [.40, .10, -.36, -.04], [.62, .13, .06, .02], [.80, -.10, .14, .06]], shrug: [[0, 0, 0], [.5, .008, .004]] }),
    hurry2: a({ G: { ...LG, dur: .88, stride: 1.70, reach: .425, off: .56, lean: .15, curl: .12, gaze: .10, arm: .34, bend: .16, chest: .12, yaw: .11, strike: .30, push: .95, lift: .058, hand: 'loose', limp: .04, nod: .026, drop: .016, float: .04, knee: .985 }, as: 'hurry', cycles: 3, fps: 20, look: [[0, .12, 0, 0], [.34, .12, .42, .05], [.48, .10, .36, .04], [.66, .14, -.10, -.02]], face: [[0, .24, .1, .6, .08, .3], [.5, .14, 0, .7, .12, .4]] }),
    walkSqueezeL: a({ G: { ...LG, stride: 1.36, arm: .06, chest: .03 }, touch: true, cycles: 2, fps: 20, tor: [[0, 0, -.40, -.03, 0], [.5, .01, -.44, -.04, .01]], look: [[0, .13, .08, .01], [.5, .13, -.24, -.03]], shrug: [[0, .012, .012]], L: [[0, 'chest', 'relax', [.10, -.16, .01]]], R: [[0, 'pocket', null, [.004, .01, .03]]] }), // a shoulder turned away from whoever passes on his right
    /** A slow swagger with the arms a little out: he wants you to see all of him coming. */
    approach2: a({ G: { ...LG, dur: 1.22, stride: 1.56, off: .59, lean: .010, curl: .0, gaze: .13, arm: .13, bend: .10, chest: .075, sling: .080, roll: .074, limp: .10, nod: .008, hand: 'spread', hunch: .016, knee: .986, track: .112 }, as: 'approach', cycles: 2, look: [[0, .10, .04, .09], [.5, .12, -.04, -.05]], face: [[0, .04, .3, .3, .16, .3], [.5, ...DEAD_EYE]], blink: [.7] }),
    /** Head down, looking up at you from under the brow, one fist closed. */
    approach3: a({ G: { ...LG, dur: 1.04, stride: 1.60, off: .57, lean: .085, curl: .11, gaze: .30, arm: .15, bend: .10, chest: .060, sling: .045, roll: .052, limp: .16, nod: .010, hand: 'fist', hunch: .022, knee: .985 }, as: 'approach', cycles: 2, look: [[0, .30, .02, .0], [.5, .33, -.02, .03]], eye: [[0, -.20, 0]], face: [[0, .04, 0, .9, .08, .4]], blink: [] }),
    leave2: a({ G: { ...LG, dur: 1.30, stride: 1.44, curl: .15, gaze: .26, arm: .12, lean: .06, roll: .060 }, as: 'leave', touch: true, cycles: 3, fps: 20, L: [[0, 'pocket']], R: [[0, 'pocket'], [.40, 'pocket'], [.50, 'away', 'loose', [.10, -.14, -.12]], [.58, 'away', 'loose', [.16, -.20, -.12]], [.70, 'pocket', null, [.07, .02, .06]], [.80, 'pocket']], look: [[0, .30, .04, .02], [.30, .30, -.14, 0], [.38, .30, .14, .02], [.46, .29, -.12, 0], [.60, .24, 0, .02]], face: [[0, .05, 0, .3, .34, .1], [.46, .10, .1, .4, .30, .3]] }),
    follow2: again('follow', { look: [[0, .13, .20, .03], [.16, .16, .88, .12], [.40, .18, .96, .06], [.50, .17, .92, .20], [.70, .14, .16, .02], [.82, .15, .10, .02]], tor: [[0, .01, .06, -.01, 0], [.30, .03, .24, -.04, 0], [.66, .01, .10, -.01, 0]], R: [[0, 'hang'], [.22, 'low', 'flat', [.14, -.04, -.06]], [.44, 'low', 'cup', [.12, -.02, -.02]], [.62, 'hang'], [1, 'hang']], face: [[0, .05, .1, .4, .16, .2], [.24, .24, .4, .3, 0, .1], [.44, .10, .2, .6, .06, .3], [.70, ...DEAD_EYE]] }),
    flee3: a({ G: { ...LG, dur: .76, stride: 2.18, reach: .41, off: .47, flat: .06, rise: .26, strike: .20, push: 1.05, lift: .12, lean: .30, curl: .20, gaze: .22, arm: .55, bend: .22, chest: .13, yaw: .12, roll: .040, track: .070, limp: .05, nod: .030, sling: .03, hand: 'fist', knee: .962, float: 0, drop: .02 }, as: 'flee', touch: 'l', cycles: 2, L: [[0, 'cover', null, [.05, .02, .02]], [.5, 'cover', null, [.05, .03, .03]]], look: [[0, .26, 0, .03], [.5, .30, -.05, 0]], face: [[0, .35, .7, .2, .30, .5]] }),
    // the hand, the demand
    beg4: again('beg', { warp: .35, look: [[0, .15, .02, -.04], [.22, .16, .02, -.10], [.40, .12, .30, .02], [.52, .14, .24, .02], [.64, .17, 0, .05]], face: [[0, ...DEAD_EYE], [.30, .16, .5, .2, .06, .1], [.44, .10, .3, .3, .10, .2], [.70, ...DEAD_EYE]], R: [[0, 'demand', null, [.02, -.03, -.02]], [.26, 'demand', 'loose', [.02, -.05, -.04]], [.34, 'demand', 'flat', [.01, .01, .02]], [.74, 'demand', 'flat', [.02, -.01, .01]]], L: [[0, 'hang'], [.5, 'hang', 'fist', [.01, .01, 0]]] }),
    beg5: a({ as: 'beg2', dur: 4.0, fps: 20, hand: { side: 'R', y: 1.30, z: .52 }, feet: [[.150, .00, .20], [-.160, .06, -.18]], // both palms turned up, low and wide: what else is there to talk about
      hip: [[0, 0, -.014, .030, .03, .02, .01], [.5, .012, -.022, .046, .04, .05, .02]], tor: [[0, .06, .04, 0, .06], [.30, .12, .07, .02, .08], [.65, .10, -.05, -.02, .08]], look: [[0, .16, 0, .06], [.24, .19, .08, .12], [.36, .18, -.08, .02], [.48, .19, .08, .10], [.70, .15, 0, .04]], face: [[0, .06, .4, .3, .10, .2], [.28, .26, .6, .3, .02, .1], [.46, .18, .5, .4, .04, .2], [.70, .05, .1, .7, .18, .4]], shrug: [[0, 0, 0], [.28, .022, .024], [.55, .006, .006]],
      R: [[0, 'low', 'flat', [.04, -.02, .06]], [.28, 'low', 'spread', [.09, .06, .08]], [.55, 'low', 'flat', [.05, 0, .07]]], L: [[0, 'low', 'flat', [.10, -.06, -.02]], [.30, 'low', 'spread', [.17, .03, 0]], [.58, 'low', 'flat', [.11, -.03, 0]]] }),
    argue: a({ dur: 5.0, fps: 20, hand: { side: 'R', y: 1.44, z: .56 }, feet: [[.140, -.02, .20], [-.150, .10, -.12]], // counts it out for you on the air, finger by finger, and means every one
      hip: [[0, 0, -.014, .030, .03, .06, .01], [.40, .016, -.022, .050, .04, .10, .02], [.75, -.02, -.016, .030, .03, .04, -.02]], tor: [[0, .08, .10, 0, .06], [.22, .14, .14, .02, .08], [.34, .09, .10, .01, .06], [.46, .15, .15, .02, .08], [.70, .06, -.02, -.02, .05]], look: [[0, .16, 0, .03], [.20, .20, .02, .06], [.34, .15, 0, -.02], [.48, .21, .02, .08], [.72, .12, -.36, -.04], [.84, .13, -.30, -.02]], face: [[0, .10, .1, .6, .12, .3], [.18, .30, .3, .7, 0, .2], [.30, .08, .1, .7, .1, .4], [.44, .34, .3, .8, 0, .2], [.58, .12, .1, .6, .1, .3], [.76, .20, .5, .2, .06, .1]],
      R: [[0, 'point', null, [.02, -.05, -.05]], [.20, 'point', null, [0, .01, 0]], [.30, 'point', null, [.02, -.05, -.05]], [.44, 'point', 'two', [0, .015, 0]], [.56, 'point', 'two', [.03, -.05, -.05]], [.76, 'open', 'flat', [0, 0, .04]], [.90, 'open', 'relax', [0, -.04, .02]]], L: [[0, 'hang', 'fist', [.01, .01, .02]], [.76, 'open', 'relax', [.02, -.10, -.02]]] }),
    // no, and what comes after it
    reject2: a({ as: 'reject', dur: 2.6, fps: 20, once: true, blink: [.30], // half turned away already; the hand closes the subject behind him
      look: [[0], [.16, .10, .30, .04], [.34, .02, .72, .10], [.56, .16, .60, .06], [.74, .18, .06, .02], [1]], tor: [[0], [.18, -.02, .10, 0, -.01], [.42, .02, .28, -.02, .05], [.62, .04, .20, 0, .07], [1]], hip: [[0], [.40, .034, -.010, -.02, .02, .12, .036], [.64, .032, -.008, -.01, .02, .10, .034], [1]], face: [[0], [.18, .06, .2, .4, .4, .3], [.40, .12, 0, .5, .46, .5], [.70, .05, 0, .8, .2, .5], [1]], R: [[0, 'hang'], [.24, 'low', 'flat', [.10, .06, -.06]], [.38, 'away', 'flat', [.04, -.10, -.04]], [.46, 'away', 'loose', [.10, -.18, -.06]], [.72, 'hang'], [1, 'hang']], shrug: [[0], [.24, .012, .018], [.46, -.006, -.012], [1]] }),
    rage2: a({ as: 'rage', dur: 3.0, fps: 22, once: true, hit: .30, // one stamp, both arms thrown wide, and he turns a full slow no on you
      steps: [[0, .14, .30, .190, .14, .16, .16], home(0, .74, .90, .04)], hip: [[0], [.14, -.04, -.02, -.02, .02, .06, -.03], [.30, .02, -.090, .06, .12, .02, .01], [.40, .0, -.030, .02, .0, 0, 0], [.62, -.02, -.030, .03, .02, .02, 0], [1]], tor: [[0], [.16, .10, .05, 0, .12], [.30, .26, 0, 0, .14], [.42, -.10, 0, 0, -.14], [.60, -.02, .10, 0, -.06], [.76, .06, -.06, 0, .06], [1]], look: [[0], [.16, .26, 0, 0], [.32, .24, 0, .02], [.44, .02, 0, .04], [.54, .06, .22, .06], [.64, .08, -.20, -.04], [.76, .14, .06, .02], [1]], face: [[0], [.18, .04, 0, 1, .3, .8], [.32, .75, .1, 1, 0, .3], [.50, .85, .3, .9, 0, .2], [.68, .24, .1, .9, .1, .5], [1]], shrug: [[0], [.30, -.016, -.016], [.44, .036, .036], [.70, .006, .006], [1]],
      L: [[0, 'hang'], [.18, 'slam', null, [.02, .10, -.04]], [.30, 'slam'], [.44, 'wide', null, [.02, .06, 0]], [.60, 'wide', 'claw', [-.03, 0, .02]], [.82, 'hang', 'fist', [.03, .02, .03]], [1, 'hang']], R: [[0, 'hang'], [.17, 'slam', null, [.02, .10, -.04]], [.30, 'slam'], [.45, 'wide', null, [.02, .10, 0]], [.62, 'wide', 'claw', [-.03, .02, .02]], [.84, 'hang', 'fist', [.03, .02, .03]], [1, 'hang']] }),
    giveUp2: a({ as: 'giveUp', dur: 3.0, fps: 18, once: true, blink: [.34], // the arms simply fall; a look at the sky as if it had promised something
      shrug: [[0], [.18, .040, .040], [.34, -.022, -.022], [.70, -.010, -.010], [1]], R: [[0, 'hang'], [.18, 'open', null, [-.02, .02, 0]], [.34, 'hang', 'relax', [.04, -.02, .02]], [1, 'hang']], L: [[0, 'hang'], [.20, 'open', null, [-.02, 0, 0]], [.36, 'hang', 'relax', [.04, -.02, .02]], [1, 'hang']], look: [[0], [.18, .14, 0, .06], [.42, -.30, .10, .08], [.62, -.26, -.06, 0], [.78, .28, 0, .02], [1]], tor: [[0], [.18, -.02, 0, 0, -.04], [.36, .06, 0, 0, .10], [.78, .10, .02, 0, .12], [1]], face: [[0], [.18, .06, .7, 0, .04, 0], [.44, .20, .5, 0, .30, .2], [.70, .05, .1, .2, .60, 0], [1]] }),
    thanks2: a({ as: 'thanks', dur: 2.6, fps: 18, once: true, blink: [.36], // one deep nod, a hand laid flat on the air between you
      look: [[0], [.20, .10, 0, .02], [.40, .50, .02, .04], [.54, .46, .02, .04], [.70, .08, 0, -.05], [1]], tor: [[0], [.42, .15, .03, 0, .12], [.56, .13, .03, 0, .11], [.76, .04, 0, 0, .05], [1]], R: [[0, 'hang'], [.26, 'low', 'flat', [.06, .06, -.02]], [.42, 'low', 'flat', [.05, -.01, .0]], [.58, 'low', 'relax', [.08, .02, -.03]], [.82, 'hang'], [1, 'hang']], face: [[0], [.22, .05, .6, -.2, .08, 0], [.44, .04, .4, -.3, .75, .1], [.66, .06, .6, -.3, .12, .2], [1]] }),
    // startled, cornered, hurt
    flinch3: a({ as: 'flinch', dur: 1.5, once: true, calm: true, blink: [.08, .40], steps: [[1, .05, .20, -.190, -.24, -.34, .06], [0, .16, .32, .150, -.18, .24, .05], home(1, .62, .78, .04), home(0, .80, .95, .03)], // two steps back before he knows it
      hip: [[0], [.12, .02, -.05, -.10, -.02, .04, .02], [.28, 0, -.075, -.20, .03, .02, 0], [.50, 0, -.055, -.19, .02, 0, 0], [.80, .01, -.02, -.06, .02, .02, .02], [1]], tor: [[0], [.10, .12, -.08, 0, .14], [.28, .14, .04, 0, .12], [.60, .04, 0, 0, .05], [1]], look: [[0], [.12, .04, 0, -.04], [.30, .10, 0, .02], [1]], face: [[0], [.08, .40, .9, 0, 0, 0], [.34, .25, .8, .2, 0, 0], [.65, .05, .2, .7, .1, .4], [1]], shrug: [[0], [.12, .050, .050], [.40, .020, .020], [1]], L: [[0, 'hang'], [.14, 'stop', 'spread', [.16, -.12, -.10]], [.40, 'stop', 'claw', [.17, -.18, -.12]], [.76, 'hang'], [1, 'hang']], R: [[0, 'hang'], [.16, 'stop', 'spread', [.15, -.08, -.08]], [.42, 'stop', 'claw', [.16, -.16, -.10]], [.78, 'hang'], [1, 'hang']] }),
    jumpBack: a({ dur: 1.7, once: true, calm: true, blink: [.09], steps: [[0, .04, .18, .200, -.34, .30, .08], [1, .08, .24, -.180, -.28, -.20, .08], home(0, .60, .76, .04), home(1, .78, .94, .04)], // something with wheels, far too close
      hip: [[0], [.12, .02, -.02, -.18, -.08, .10, .02], [.24, .02, -.10, -.30, .02, .08, .02], [.42, .01, -.06, -.28, .02, .04, .01], [.76, .01, -.02, -.10, .02, .02, .02], [1]], tor: [[0], [.10, -.10, .10, 0, -.08], [.26, .16, .12, 0, .12], [.48, .04, .06, 0, .04], [1]], look: [[0], [.10, .16, -.40, -.05], [.40, .12, -.52, -.06], [.66, .10, .30, .04], [1]], face: [[0], [.10, .55, 1, 0, 0, 0], [.40, .20, .5, .5, 0, .2], [.66, .10, 0, .9, .1, .5], [1]], shrug: [[0], [.10, .050, .050], [.44, .010, .010], [1]], L: [[0, 'hang'], [.14, 'wide', null, [-.06, .10, -.10]], [.40, 'wide', 'claw', [-.16, -.10, -.08]], [.72, 'hang', 'fist', [.02, .02, .02]], [1, 'hang']], R: [[0, 'hang'], [.14, 'wide', null, [-.06, .14, -.10]], [.40, 'wide', 'claw', [-.18, -.08, -.06]], [.70, 'hang', 'fist', [.02, .02, .02]], [1, 'hang']] }),
    handStop: a({ dur: 2.6, fps: 20, once: true, blink: [.70], hand: { side: 'R', y: 1.52, z: .56 }, // the palm says stop, and he looks as if it had to
      R: [[0, 'hang'], [.14, 'stop', 'flat', [.06, -.16, -.12]], [.24, 'stop'], [.50, 'stop', null, [.01, .012, .012]], [.64, 'stop', 'point', [.04, -.06, -.02]], [.82, 'hang', 'fist', [.02, .02, .03]], [1, 'hang']], hip: [[0], [.26, .0, -.016, -.030, -.02, .06, .01], [.56, .01, -.012, -.02, -.01, .05, .02], [1]], tor: [[0], [.24, -.02, .16, 0, 0], [.52, .04, .18, 0, .04], [1]], look: [[0], [.20, .08, -.06, .0], [.50, .12, 0, .04], [.70, .18, .10, .06], [1]], face: [[0], [.24, .10, .2, .7, 0, .2], [.60, .24, 0, 1, .06, .4], [.82, .05, 0, .8, .2, .5], [1]], L: [[0, 'hang'], [.26, 'hang', 'spread', [.05, .04, -.04]], [1, 'hang']] }),
    fall3: a({ as: 'fall', touch: true, dur: 2.3, once: true, ends: 'dead3', free: true, calm: true, blink: [], steps: [[1, .10, .24, -.170, .24, -.22, .06], [0, .24, .37, .150, .16, .20, .05], [1, .42, .74, ...LOOM_PRONE.feet[1], .03], [0, .45, .76, ...LOOM_PRONE.feet[0], .03]], // it takes him from behind: a stumble, the knees, the hands, the ground
      hip: [[0], [.08, .02, -.03, .05, .10, .06, .02], [.24, .01, -.08, .18, .16, -.04, -.02], [.40, .02, -.30, .28, .16, .03, 0], [.52, .02, -.545, .36, .30, .02, 0], [.66, .02, -.66, .45, .95, -.02, 0], [.77, .02, -.768, .50, 1.44, -.05, 0], [.82, .02, -.765, .50, 1.47, -.05, 0], [.90, ...LOOM_PRONE.hip], [1, ...LOOM_PRONE.hip]], tor: [[0], [.07, -.22, .12, 0, -.14], [.24, .16, -.06, .03, .14], [.42, .20, .04, -.02, .20], [.60, .10, .02, 0, .08], [.76, -.06, .02, 0, -.10], [.88, ...LOOM_PRONE.tor], [1, ...LOOM_PRONE.tor]], look: [[0], [.07, -.24, 0, .04], [.24, .30, .04, .04], [.44, .36, .10, .06], [.60, .60, .40, .30], [.78, .56, 1.30, 1.20], [.90, ...LOOM_PRONE.look], [1, ...LOOM_PRONE.look]], face: [[0], [.07, .55, 1, 0, 0, 0], [.30, .35, .8, 0, .1, 0], [.60, .30, .4, 0, .6, .3], [.86, ...LOOM_PRONE.face], [1, ...LOOM_PRONE.face]],
      L: [[0, 'hang'], [.10, 'wide', null, [0, .05, -.10]], [.30, 'wide', null, [-.14, 0, 0]], [.50, 'lieC', 'spread', [-.03, -.10, .12]], [.76, 'lieC', 'spread'], [.88, 'lieC'], [1, 'lieC']], R: [[0, 'hang'], [.12, 'chest', 'claw'], [.44, 'chest', 'claw', [0, -.04, .02]], [.62, 'lieD', 'relax', [0, .12, .06]], [.80, 'lieD'], [1, 'lieD']], mod: FIN.toesBack(D, .44, .72) }),
    dead3: a({ as: 'dead', touch: true, dur: 4, still: true, free: true, calm: true, blink: [], feet: LOOM_PRONE.feet, hip: [[0, ...LOOM_PRONE.hip]], tor: [[0, ...LOOM_PRONE.tor]], look: [[0, ...LOOM_PRONE.look]], face: [[0, ...LOOM_PRONE.face]], L: [[0, 'lieC']], R: [[0, 'lieD']], mod: (ph, S) => { S.breath = 0; FIN.toesBack(D, -2, -1)(ph, S); } }),
    // small steps that keep him out of walls, cars and people
    sideL: a({ slide: .32, dur: .95, look: [[0, .13, .06, .01]], tor: [[0, .05, .03, .02, .06], [.5, .06, -.02, -.02, .07]], face: [[0, .04, 0, .5, .16, .3]] }),
    squeezeL: a({ slide: .26, dur: 1.05, touch: true, feet: [[.110, .010, .10], [-.120, -.015, -.12]], look: [[0, .12, .60, .06], [.5, .14, .50, .04]], tor: [[0, .00, .06, 0, .0], [.5, -.02, .03, 0, -.01]], face: [[0, .02, .2, .3, .20, .6]], shrug: [[0, .020, .020]], L: [[0, 'chest', 'relax', [.10, -.16, .01]], [.5, 'chest', 'relax', [.10, -.15, .012]]], R: [[0, 'chest', 'flat', [.04, -.02, .012]], [.5, 'chest', 'flat', [.04, -.012, .014]]] }), // back to the wall, belly in, hands flat on his own chest
    backStep: a({ G: { ...LG, dur: 1.16, stride: .86, off: .62, strike: .08, push: .45, lift: .045, lean: 0, curl: .04, arm: .10, gaze: .14, chest: .03, yaw: .04, limp: .08, nod: .008, knee: .978, track: .118 }, back: true, cycles: 2, look: [[0, .14, 0, 0], [.28, .12, .62, .06], [.42, .12, .56, .05], [.62, .14, 0, .02]] }),
    turnL: a({ turn: .80, dur: 1.0, look: [[0, .12, .20, .02], [.5, .12, .16, 0]], tor: [[0, .05, .07, 0, .07], [.5, .05, .05, -.02, .07]] }),
  });
  Object.assign(c, {
    standR: flipped('stand'), idle2R: flipped('idle2'), walkR: flipped('walk'), hurryR: flipped('hurry2'), approachR: flipped('approach'), walkSqueezeR: mirror(c.walkSqueezeL), followR: mirror(c.follow), followR2: flipped('follow2', { as: 'followR' }),
    begR: flipped('beg'), beg2R: flipped('beg2'), beg3R: flipped('beg3'), beg5R: flipped('beg5'), blockR: flipped('block'), rejectR: flipped('reject'), rageR: flipped('rage'), giveUpR: flipped('giveUp'), leaveR: flipped('leave'), flinch2: flipped('flinch'), cower2: flipped('cower'), flee2: flipped('flee'), fall2: flipped('fall', { ends: 'dead2' }), dead2: flipped('dead'),
    sideR: mirror(c.sideL, { slide: -c.sideL.slide }), squeezeR: mirror(c.squeezeL, { slide: -c.squeezeL.slide }), turnR: mirror(c.turnL, { turn: -c.turnL.turn }), glanceBackR: mirror(c.glanceBack), wallHandR: mirror(c.wallHand, { side: 'r' }), jumpBackR: mirror(c.jumpBack),
  });
  return c;
}

// ───────────────────────── twitch: how he behaves ─────────────────────────
// He unsettles because his rhythm keeps breaking: a burst, a stop, a look at something that is not there. Small tremors run under everything except the freezes.
TWIT.stand = { hip: [-.012, -.036, 0, .04, -.05, -.022], tor: [.10, .05, .02, .13], look: [.03, 0, -.06], face: [.05, .35, -.05, 0, .10], shrug: [.022, .014], feet: [[.086, -.030, .10], [-.104, .060, -.34]] };
TWIT.arms = {
  hang: { p: [.232, .885, .105], e: [.8, 0, -1], f: [-.10, -1, .30], n: [-1, 0, -.30], c: 1, h: 'loose' },
  tuck: { p: [.075, 1.135, .235], e: [.9, -.7, -.3], f: [-.45, -.10, .55], n: [-.35, -.90, -.10], c: 1, h: 'claw' },
  ask: { p: [.06, 1.24, .42], e: [.6, -1, -.1], f: [-.05, .24, 1], n: [.05, 1, -.24], c: 0, h: 'cup' },
  high: { p: [.04, 1.42, .46], e: [.7, -1, 0], f: [-.03, .34, 1], n: [.03, 1, -.34], c: 0, h: 'flat' },
  dart: { p: [.02, 1.475, .53], e: [.8, -.8, 0], f: [-.02, .08, 1], n: [-.2, -1, .08], c: 0, h: 'claw' },
  stop: { p: [.09, 1.33, .36], e: [.9, -.6, -.1], f: [.05, 1, .16], n: [0, -.16, 1], c: .5, h: 'spread' },
  neck: { p: [.175, 1.450, .115], e: [1, -.35, .35], f: [-.72, .55, -.42], n: [-.60, -.25, -.76], c: 1, h: 'claw' },
  arm: { p: [-.045, 1.165, .225], e: [.8, -.8, .1], f: [-1, -.05, -.20], n: [-.15, -.30, -.95], c: 1, h: 'claw' },
  slate: { p: [.05, 1.170, .270], e: [.8, -1, -.1], f: [-.50, .45, .60], n: [-.05, .72, -.60], c: 1, h: 'spread' },
  tap: { p: [.115, 1.265, .345], e: [1, -.3, 0], f: [-.88, -.35, .10], n: [.25, -.80, -.45], c: 1, h: 'point' },
  hood: { p: [.135, 1.590, .185], e: [1, -.35, .20], f: [-.35, .85, -.40], n: [-.55, -.20, -.80], c: 1, h: 'grab' },
  there: { p: [.14, 1.40, .50], e: [.8, -.8, 0], f: [.12, .06, 1], n: [-.7, -.7, .05], c: 0, h: 'point' },
  mouth: { p: [.055, 1.425, .245], e: [.8, -.9, 0], f: [-.40, .90, -.08], n: [-.10, .05, -1], c: 1, h: 'loose' },
  hugA: { p: [-.085, 1.135, .200], e: [.8, -.8, .1], f: [-.95, .22, -.30], n: [-.20, 0, -1], c: 1, h: 'claw' }, hugB: { p: [-.080, 1.215, .245], e: [.8, -.7, .2], f: [-.95, .20, -.30], n: [-.20, 0, -1], c: 1, h: 'claw' },
  out: { p: [.440, 1.190, .120], e: [.4, -.5, -1], f: [.75, -.10, .50], n: [.05, -1, 0], c: 1, h: 'spread' },
  floor: { p: [.060, .185, .40], e: [.9, .2, -.6], f: [-.08, -.75, .62], n: [-.1, -.60, -.76], c: 0, h: 'claw' },
  shin: { p: [.030, .400, .430], e: [1, .1, -.3], f: [-1, -.12, -.10], n: [-.10, 0, -1], c: 0, h: 'grab' },
  show: { p: [.075, 1.300, .33], e: [.8, -1, 0], f: [-.30, .60, .70], n: [-.10, .72, -.60], c: .5, h: 'grab' },
  cover: { p: [.030, 1.570, .215], e: [1, -.20, .70], f: [-.50, .85, -.30], n: [-.10, -.35, -.93], c: 1, h: 'claw' },
  pocket: { p: [.196, .950, .055], e: [.9, .1, -1], f: [-.10, -.98, .12], n: [-1, 0, -.15], c: 1, h: 'loose' },
  breath: { p: [.066, 1.400, .290], e: [.8, -.9, 0], f: [-.28, .92, .04], n: [-.55, .05, -.80], c: 1, h: 'cup' },
  nose: { p: [.030, 1.500, .240], e: [1, -.3, .2], f: [-.88, .28, -.20], n: [-.05, -.35, -1], c: 1, h: 'loose' },
  wall: { p: [.480, 1.27, .08], e: [.2, -1, -.4], f: [.08, .97, .16], n: [1, 0, 0], c: 0, h: 'spread' },
  shade: { p: [.112, 1.478, .385], e: [.9, -.7, 0], f: [-.14, .97, .16], n: [-1, 0, -.15], c: 0, h: 'flat' },
  lieC: { p: [.300, 1.400, .105], e: [1, -.3, 0], f: [-.20, .95, .05], n: [0, 0, 1], c: 1, h: 'relax' }, lieD: { p: [.290, .905, .085], e: [.9, .2, .1], f: [.06, -1, .05], n: [0, 0, 1], c: 1, h: 'relax' },
  lieA: { p: [.470, 1.060, -.132], e: [.9, .3, -.15], f: [.35, -.93, .02], n: [.05, .05, 1], c: 1, h: 'relax' }, lieB: { p: [.085, 1.035, .195], e: [1, -.4, -.2], f: [-.85, -.45, -.10], n: [0, 0, -1], c: 1, h: 'loose' },
};
/** Nerves. Whole numbers of waves per clip, so nothing jumps where clips meet. */
TWIT.tic = (ph, S, dur) => {
  const n = (hz) => Math.max(1, Math.round(hz * dur)), s = (hz, p = 0) => Math.sin(TAU * n(hz) * ph + p) - Math.sin(p), gust = Math.sin(PI * ((ph * n(.45)) % 1)) ** 2;
  S.look[1] += .030 * gust * s(1.7); S.look[0] += .018 * gust * s(2.3); S.look[2] += .030 * gust * s(1.1); S.tor[1] += .014 * gust * s(1.3); S.shrug[0] += .006 * gust * s(2.9); S.shrug[1] += .005 * gust * s(2.4);
  S.face[0] = Math.max(0, S.face[0] + .05 * gust * s(3.1)); S.face[1] += .12 * gust * s(1.9);
  for (const [a, q] of [[S.L, 0], [S.R, 1.3]]) if (a) for (let i = 0; i < 4; i++) a[13 + i] = Math.max(-.05, a[13 + i] + .055 * gust * (Math.sin(TAU * n(3.4) * ph + q + i * .9) - Math.sin(q + i * .9)));
};
const TG = { dur: .98, stride: 1.22, off: .57, flat: .08, rise: .34, strike: .24, push: 1.0, lift: .060, track: .046, toeOut: .05, yaw: .115, chest: .06, roll: .045, shift: .020, lean: .11, curl: .14, gaze: .05, knee: .972, float: -.10, arm: .24, bend: .12, sling: .006, nod: .022, drop: .005, asym: -.30, limp: .12, hunch: .018, skew: .05, tilt: -.05 };
const TWIT_DOWN = { hip: [0, -.728, -.44, -1.49, -.12, -.04], tor: [-.05, -.06, -.04, -.12], look: [-2.10, -.42, -.12], face: [.26, .1, 0, .92, 0], feet: [[.120, .330, .20], [-.130, .100, -.16]] };

const TWIT_PRONE = PRONE(TWIT, -.722, .440, -.362);

function twitClips(D) {
  const book = new Map(), a = (C) => { const m = (C.slide || C.turn ? shuffle : act)(D, C); book.set(m, C); return m; }, F = D.stand.feet, home = (f, t0, t1, lift = .05) => [f, t0, t1, ...F[f], lift];
  const WIDE = [.10, .9, -.1, 0, 0], KEEN = [.06, .5, .25, 0, .25];
  /** Lips and jaw of a man arguing with himself. No sound, no words: uneven bursts with breaths between. */
  const mutter = (S, ph, dur, k) => { if (k <= 0) return; const n = (hz) => TAU * Math.max(1, Math.round(hz * dur)) * ph, g = .5 + .5 * Math.sin(n(.9)); S.face[0] = Math.max(0, S.face[0] + k * g * (.16 + .16 * Math.sin(n(3.7)) + .10 * Math.sin(n(5.9) + 1))); S.look[0] += k * g * .025 * Math.sin(n(1.9)); S.face[1] += k * .25 * Math.sin(n(1.3)); };
  const CROUCH = { ...TG, dur: .86, stride: .96, lift: .070, crouch: .150, knee: .965, lean: .20, curl: .22, track: .080, limp: 0, skew: 0, nod: .012, strike: .10, push: .85, tilt: 0 };
  const c = {
    // ── at rest
    stand: a({ dur: 4.6, home: true, hip: [[0], [.18, -.020, -.040, .004, .04, -.03, -.03], [.30, .010, -.044, .006, .05, .02, .014], [.62, .014, -.040, 0, .04, .03, .018], [.74, -.016, -.046, 0, .05, -.05, -.024]], look: [[0], [.14, .10, .30, -.04], [.26, .10, .28, -.04], [.31, .02, -.24, -.10], [.56, .04, -.22, -.10], [.62, .14, .05, .02], [.84, .12, .04, 0]], tor: [[0], [.20, .11, .14, .02, .13], [.38, .10, -.06, 0, .14], [.70, .13, .02, .02, .15]],
      heel: [[0, 0, 0], [.08, 0, .16], [.13, 0, .02], [.18, 0, .16], [.23, 0, .02], [.28, 0, .15], [.34, 0, 0], [.80, 0, 0], [.85, .13, 0], [.90, 0, 0]], L: [[0, 'hang'], [.40, 'hang', 'fist', [.01, .03, .03]], [.55, 'hang', 'spread', [.02, .03, .04]], [.72, 'hang']] }),
    idle2: a({ touch: true, dur: 5.6, home: true, // arms round himself, cold from the inside; checks behind him
      L: [[0, 'hang'], [.12, 'hugA', null, [.04, -.02, .05]], [.18, 'hugA'], [.50, 'hugA', null, [-.012, .012, -.004]], [.82, 'hugA'], [.94, 'hang']], R: [[0, 'hang'], [.14, 'hugB', null, [.04, .02, .06]], [.20, 'hugB'], [.50, 'hugB', null, [-.012, -.006, -.004]], [.80, 'hugB'], [.92, 'hang']], shrug: [[0], [.20, .046, .044], [.78, .050, .048]],
      look: [[0], [.20, .26, .04, 0], [.36, .28, .06, .02], [.43, .04, -.95, .06], [.55, .02, -1.02, .06], [.61, .10, .50, -.06], [.70, .06, .55, -.06], [.80, .20, .05, 0]], tor: [[0], [.20, .16, .02, .02, .22], [.38, .17, .04, .02, .24], [.46, .13, -.24, 0, .18], [.56, .13, -.26, 0, .18], [.63, .15, .16, .03, .20], [.80, .16, .02, .02, .20]], face: [[0], [.30, .10, .3, 0, .35, .4], [.44, ...WIDE], [.56, ...WIDE], [.80, .06, .3, 0, .1, .2]],
      mod: (ph, S) => { const k = hill(ph, .16, .24, .74, .84), s = Math.sin(TAU * 34 * ph) * k; S.tor[2] += .010 * s; S.shrug[0] += .004 * s; S.L[1] += .014 * Math.sin(TAU * 13 * ph) * k; S.R[1] -= .014 * Math.sin(TAU * 13 * ph) * k; } }),
    idle3: a({ touch: true, dur: 6.0, home: true, steps: [[1, .42, .48, -.150, -.050, -.55, .05], [1, .82, .88, ...F[1], .05]], // plucks at his own sleeve, finds something, holds it to the light, loses interest
      L: [[0, 'hang'], [.12, 'tuck', 'relax', [.02, .02, .02]], [.60, 'tuck', 'relax', [.02, .04, .03]], [.78, 'hang']], R: [[0, 'hang'], [.11, 'tap', 'pinch', [-.02, -.10, -.06]], [.16, 'tap', 'pinch', [-.03, -.13, -.07]], [.19, 'tap', 'pinch', [0, -.09, -.05]], [.24, 'tap', 'pinch', [-.04, -.14, -.07]], [.27, 'tap', 'pinch', [0, -.08, -.05]], [.40, 'show', 'pinch', [.02, .17, .02]], [.58, 'show', 'pinch', [.03, .19, .03]], [.63, 'out', 'spread', [-.06, .04, .06]], [.76, 'hang']],
      look: [[0], [.12, .55, .06, .08], [.30, .60, .02, -.08], [.40, .05, -.10, .14], [.50, -.02, -.12, -.10], [.58, .04, -.12, .16], [.66, .30, -.50, 0], [.76, .06, .30, -.05]], tor: [[0], [.14, .20, .06, 0, .22], [.30, .21, .04, 0, .23], [.42, .04, -.10, .03, .08], [.60, .04, -.10, .03, .08], [.72, .12, -.08, .02, .14]], face: [[0], [.16, .05, .1, .3, .25, .5], [.40, ...WIDE], [.52, .10, .8, .3, 0, .5], [.64, .04, .1, .1, .2, .1]] }),
    walk: a({ G: TG, cycles: 2, look: [[0, .06, .10, -.05], [.20, .10, -.16, 0], [.42, .04, -.20, -.08], [.52, .08, .40, .04], [.70, .07, .36, .02]], R: [[0, 'tuck'], [.5, 'tuck', 'loose', [.01, -.02, .01]]] }),
    hurry: a({ G: { ...TG, dur: .74, stride: 1.38, reach: .345, off: .54, lean: .19, curl: .16, arm: .30, bend: .34, chest: .09, nod: .030, lift: .075, push: 1.05, gaze: .02 }, cycles: 2, look: [[0, .04, .06, 0], [.40, .04, -.10, -.04], [.55, .02, -.55, .02], [.68, .04, -.40, .02]], face: [[0, .20, .6, .1, 0, .1]] }),
    /** He does not come straight: a crouched half-run with the head cocked, hands already busy in front of him. */
    approach: a({ G: { ...TG, dur: .78, stride: 1.20, crouch: .055, lean: .17, curl: .17, lift: .078, skew: .12, yaw: .14 }, cycles: 3, look: [[0, .02, 0, -.16], [.30, .02, .03, -.18], [.38, .03, 0, .16], [.66, .02, -.03, .18], [.74, .02, 0, -.14]], tor: [[0, 0, .12, .04, 0], [.34, 0, .10, .04, 0], [.42, 0, -.12, -.03, 0], [.74, 0, -.10, -.03, 0]], face: [[0, .10, .8, .1, 0, 0], [.40, ...KEEN], [.70, .12, .9, 0, 0, 0]], L: [[0, 'tuck'], [.30, 'tuck', 'spread', [.02, .03, .05]], [.55, 'tuck', 'claw', [-.01, -.02, .02]]], R: [[0, 'tuck', null, [.03, .04, .02]], [.22, 'tuck', 'claw', [0, .02, .06]], [.62, 'tuck', 'spread', [.03, .06, .08]]] }),
    spot: a({ dur: 1.9, once: true, blink: [.62, .70], // the whole man stops mid-tremor, then the head snaps, then a small drop into the knees
      look: [[0], [.10, .24, .30, .02], [.22, .24, .32, .02], [.29, -.02, -.04, .14], [.52, .0, 0, .16], [.62, .0, 0, -.18], [.84, .02, 0, -.16], [1]], eye: [[0], [.16, -.10, -.50], [.26, 0, 0], [1]], tor: [[0], [.20, .09, .10, 0, .12], [.34, .02, -.02, 0, .03], [.56, .16, .05, .02, .18], [.84, .17, .05, .02, .19], [1]], hip: [[0], [.24, -.012, -.030, 0, .04, -.05, -.02], [.33, -.01, .000, -.02, 0, -.02, -.01], [.52, -.01, -.075, .01, .06, .02, .01], [.84, -.01, -.070, .01, .06, .02, .01], [1]], face: [[0], [.26, ...WIDE], [.50, .16, 1, 0, 0, 0], [.66, ...KEEN], [1]], L: [[0, 'hang'], [.24, 'hang', 'spread'], [.52, 'tuck'], [.84, 'tuck', 'claw', [.01, .01, .03]], [1, 'hang']], R: [[0, 'hang'], [.24, 'hang', 'spread'], [.56, 'tuck', null, [.02, .03, .01]], [.84, 'tuck', null, [.02, .04, .04]], [1, 'hang']] }),
    // ── asking
    beg: a({ dur: 3.4, hand: { side: 'R', y: 1.26, z: .50 }, feet: [[.090, -.04, .14], [-.090, .13, -.14]], // a small cupped hand, offered and taken back
      hip: [[0, -.010, -.060, .02, .06, .02, .01], [.30, -.006, -.072, .045, .07, .06, .015], [.44, -.020, -.060, .0, .05, -.02, -.02], [.70, -.004, -.076, .05, .07, .06, .02]], tor: [[0, .16, .06, .03, .17], [.30, .20, .12, .05, .18], [.44, .13, -.04, 0, .16], [.70, .21, .13, .05, .19]], look: [[0, .02, 0, .14], [.28, -.02, 0, .22], [.42, .16, .30, .02], [.52, .10, .22, .02], [.60, -.02, 0, -.16], [.86, 0, 0, -.18]], face: [[0, .08, .8, -.3, 0, .1], [.42, .05, .3, .1, .3, .2], [.62, .12, 1, -.4, 0, 0]],
      R: [[0, 'ask'], [.28, 'ask', null, [-.01, .03, .05]], [.40, 'tuck', 'cup', [0, .02, .10]], [.50, 'tuck', 'cup', [0, .03, .11]], [.60, 'ask', null, [-.02, .03, .06]], [.84, 'ask', null, [-.01, .01, .03]]], L: [[0, 'tuck'], [.5, 'tuck', 'loose', [.0, .02, .01]]] }),
    beg2: a({ dur: 2.8, hand: { side: 'R', y: 1.44, z: .56 }, feet: [[.100, -.06, .16], [-.090, .18, -.10]], // higher now, and it keeps arriving from a slightly different place
      hip: [[0, 0, -.060, .05, .08, .06, .01], [.24, .03, -.070, .07, .08, .10, .03], [.50, -.03, -.055, .06, .08, .02, -.02], [.76, .01, -.082, .085, .10, .08, .02]], tor: [[0, .20, .10, .03, .16], [.24, .22, .16, .07, .17], [.50, .20, .02, -.04, .16], [.76, .26, .14, .04, .18]], look: [[0, 0, 0, .10], [.22, -.02, -.03, .24], [.46, -.02, .04, -.22], [.72, .02, 0, .04]], face: [[0, ...WIDE], [.30, .16, .7, .2, 0, .2], [.55, .08, 1, -.2, 0, 0], [.80, .22, .5, .4, 0, .3]],
      R: [[0, 'high'], [.14, 'high', null, [.03, -.03, -.05]], [.22, 'high', 'spread', [.05, .02, .03]], [.40, 'high', null, [.04, -.04, -.05]], [.48, 'high', 'spread', [-.05, .03, .02]], [.66, 'high', null, [-.02, -.05, -.06]], [.74, 'high', 'spread', [-.01, .05, .05]], [.90, 'high', null, [0, .01, .01]]], L: [[0, 'tuck', 'claw', [.02, .02, .04]], [.5, 'tuck', 'fist', [0, 0, .02]]] }),
    beg3: a({ dur: 2.4, hand: { side: 'both', y: 1.50, z: .58 }, feet: [[.110, .10, .12], [-.110, .10, -.12]], heel: [[0, .20, .20], [.25, .34, .30], [.5, .18, .22], [.75, .34, .34]], // both hands, on his toes, in your face, gone, back again
      hip: [[0, 0, -.030, .10, .10, 0, 0], [.25, .02, -.020, .13, .10, .04, .02], [.5, -.01, -.045, .09, .10, -.02, 0], [.75, -.02, -.016, .14, .11, -.05, -.02]], tor: [[0, .22, 0, 0, .13], [.25, .27, .07, .04, .12], [.5, .20, -.02, 0, .15], [.75, .28, -.08, -.04, .12]], look: [[0, .04, 0, .05], [.25, .06, 0, .20], [.5, .02, 0, -.04], [.75, .07, 0, -.22]], face: [[0, .20, 1, .1, 0, 0], [.25, .42, .9, .5, 0, 0], [.5, .12, 1, 0, 0, .1], [.75, .46, .9, .5, 0, 0]],
      R: [[0, 'high', null, [.03, .02, .02]], [.12, 'high', null, [.05, -.02, -.10]], [.25, 'high', 'spread', [0, .06, .06]], [.40, 'high', null, [.02, .05, .04]], [.75, 'high', null, [.05, .0, -.08]]], L: [[0, 'high', null, [.05, 0, -.08]], [.25, 'high', null, [.06, -.01, -.10]], [.62, 'high', null, [.05, -.02, -.10]], [.75, 'high', 'spread', [0, .07, .06]], [.90, 'high', null, [.02, .05, .03]]] }),
    block: a({ dur: 2.8, hand: { side: 'both', y: 1.34, z: .30 }, feet: [[.150, .02, .24], [-.150, .02, -.24]], // sidesteps like a goalkeeper: always half a beat before you
      steps: [[0, .04, .12, .330, .02, .24, .07], [1, .12, .20, -.020, .03, -.20, .06], [1, .36, .43, -.150, .02, -.24, .04], [0, .43, .50, .150, .02, .24, .04], [1, .54, .62, -.330, .02, -.24, .07], [0, .62, .70, .020, .03, .20, .06], [0, .86, .92, .150, .02, .24, .04], [1, .92, .985, -.150, .02, -.24, .04]], hip: [[0, 0, -.115, .02, .08, 0, 0], [.05, -.02, -.130, .02, .08, .04, -.03], [.16, .155, -.100, .02, .08, .04, .03], [.34, .150, -.125, .03, .09, .02, .01], [.48, 0, -.110, .02, .08, 0, 0], [.55, .02, -.130, .02, .08, -.04, .03], [.66, -.155, -.100, .02, .08, -.04, -.03], [.84, -.150, -.125, .03, .09, -.02, -.01]],
      tor: [[0, .16, 0, 0, .14], [.10, .17, .04, -.09, .14], [.24, .15, 0, .06, .14], [.50, .17, 0, 0, .15], [.60, .17, -.04, .09, .14], [.74, .15, 0, -.06, .14]], look: [[0, 0, 0, 0], [.10, 0, -.10, .10], [.30, .02, -.16, -.08], [.60, 0, .10, -.10], [.80, .02, .16, .08]], face: [[0, ...WIDE], [.30, ...KEEN], [.55, ...WIDE], [.80, ...KEEN]],
      L: [[0, 'stop', null, [.10, 0, 0]], [.14, 'stop', null, [.20, .06, .02]], [.38, 'stop', 'claw', [.10, -.04, .03]], [.66, 'stop', null, [.04, -.02, .02]]], R: [[0, 'stop', null, [.10, 0, 0]], [.16, 'stop', null, [.04, -.02, .02]], [.50, 'stop', 'claw', [.10, -.02, 0]], [.64, 'stop', null, [.20, .06, .02]], [.86, 'stop', 'claw', [.12, -.04, .03]]] }),
    follow: a({ G: { ...TG, dur: .82, stride: 1.18, crouch: .040, lean: .13, skew: .10, curl: .17 }, cycles: 4, look: [[0, .0, .90, .18], [.18, -.02, 1.0, .26], [.26, .08, .10, 0], [.33, .06, .05, 0], [.39, -.02, .95, -.05], [.62, 0, 1.0, .10], [.70, .02, -.65, 0], [.78, .02, -.60, 0], [.85, -.02, .92, .12]], tor: [[0, .02, .22, -.05, 0], [.28, 0, .02, 0, 0], [.42, .03, .25, -.08, .02], [.72, 0, -.12, 0, 0], [.88, .02, .22, -.05, 0]], face: [[0, .10, .8, 0, 0, .1], [.40, ...KEEN], [.72, ...WIDE]], L: [[0, 'tuck'], [.40, 'tuck', 'spread', [.08, .05, .06]], [.70, 'tuck']], R: [[0, 'tuck', null, [.02, .03, 0]], [.5, 'tuck', 'loose', [0, -.01, .02]]], mod: (ph, S) => mutter(S, ph, 3.28, .7) }), // you are on his left
    // ── answers
    reject: a({ dur: 1.9, once: true, blink: [.46], // recoils as if the word had been thrown, then studies you, head on one side
      look: [[0], [.12, -.10, -.30, .14], [.24, -.06, -.36, .12], [.40, .04, .02, -.22], [.60, .02, 0, -.28], [.70, .02, 0, .24], [.86, .02, 0, .22], [1]], tor: [[0], [.12, -.08, -.20, .03, .04], [.26, -.05, -.18, .03, .06], [.44, .15, .06, .02, .18], [.84, .16, .06, .02, .18], [1]], hip: [[0], [.13, -.02, -.055, -.075, -.03, -.08, -.02], [.42, -.01, -.050, .0, .05, .02, 0], [.84, -.01, -.050, .01, .05, .02, 0], [1]], steps: [[1, .05, .15, -.120, -.12, -.34, .05], [1, .80, .93, ...F[1], .04]], face: [[0], [.12, .24, 1, 0, .5, .3], [.26, ...WIDE], [.44, .04, -.1, .7, .15, .6], [.84, .04, -.1, .6, .15, .5], [1]], L: [[0, 'hang'], [.12, 'stop', null, [.06, -.02, -.06]], [.30, 'tuck'], [.84, 'tuck', 'fist'], [1, 'hang']], R: [[0, 'hang'], [.14, 'stop', null, [.10, .02, -.08]], [.34, 'tuck', null, [.02, .04, 0]], [.84, 'tuck', 'fist', [.02, .04, 0]], [1, 'hang']] }),
    rage: a({ touch: true, dur: 2.8, once: true, blink: [], // spins up on the spot, slaps the air, one hard stamp among short steps, and is empty
      steps: [[0, .12, .20, .110, .04, .20, .06], [1, .21, .31, -.120, .06, -.24, .17], [0, .33, .40, .100, -.02, .16, .05], [1, .42, .50, -.110, .05, -.30, .06], home(0, .74, .84), home(1, .86, .95)], hip: [[0], [.10, -.01, -.070, -.02, .05, .06, .03], [.21, .03, -.075, .02, .07, -.10, .03], [.31, -.03, -.075, .02, .07, .12, -.03], [.41, .03, -.075, .02, .07, -.10, .03], [.51, -.02, -.080, .02, .08, .06, -.02], [.68, 0, -.110, 0, .08, 0, 0], [.86, -.01, -.06, 0, .05, -.03, -.01], [1]], tor: [[0], [.08, -.06, 0, 0, 0], [.20, .28, .26, .08, .16], [.30, .16, -.28, -.08, .14], [.40, .30, .24, .08, .17], [.52, .20, -.14, -.04, .16], [.70, .34, .02, .02, .28], [.84, .18, .04, .02, .20], [1]],
      look: [[0], [.08, -.22, 0, 0], [.20, .16, .22, .16], [.30, .0, -.24, -.14], [.40, .18, .18, .14], [.52, .04, 0, -.10], [.70, .52, .04, .10], [.84, .20, .16, .06], [1]], face: [[0], [.10, .80, .4, 1, 0, .2], [.30, .95, .5, 1, .2, .4], [.52, .85, .4, 1, 0, .3], [.68, .20, .3, .2, .6, .2], [1]], L: [[0, 'hang'], [.10, 'cover', 'fist', [.12, -.02, .10]], [.20, 'out', 'spread', [-.02, -.06, .16]], [.30, 'cover', 'claw', [.10, 0, .10]], [.41, 'out', 'fist', [-.08, -.14, .14]], [.54, 'cover', 'grab', [.03, -.02, .02]], [.70, 'cover', 'grab', [.02, -.04, .02]], [.86, 'tuck'], [1, 'hang']], R: [[0, 'hang'], [.12, 'cover', 'fist', [.14, .02, .08]], [.24, 'cover', 'claw', [.10, -.02, .12]], [.31, 'out', 'spread', [-.04, -.08, .18]], [.42, 'cover', 'fist', [.12, 0, .12]], [.51, 'out', 'fist', [-.08, -.12, .16]], [.62, 'cover', 'grab', [.03, .02, .03]], [.72, 'cover', 'grab', [.02, .0, .03]], [.88, 'tuck'], [1, 'hang']], mod: (ph, S) => mutter(S, ph, 2.8, .5 * hill(ph, .66, .72, .90, .98)) }),
    giveUp: a({ touch: 'r', dur: 2.5, once: true, blink: [.38, .44], // simply switches off: a shrug up to the ears and you no longer exist
      shrug: [[0], [.14, .062, .058], [.26, .060, .056], [.36, -.006, -.010], [1]], look: [[0], [.16, .02, 0, .22], [.28, .04, .02, .22], [.42, .40, .46, .06], [.72, .46, .60, .04], [1]], tor: [[0], [.16, .06, 0, .03, .12], [.38, .15, .06, 0, .22], [.72, .15, .18, 0, .22], [1]], L: [[0, 'hang'], [.17, 'out', 'flat', [-.10, -.02, .10]], [.28, 'out', 'flat', [-.09, -.01, .11]], [.44, 'hang'], [1, 'hang']], R: [[0, 'hang'], [.18, 'out', 'flat', [-.12, -.03, .10]], [.28, 'out', 'flat', [-.11, -.02, .11]], [.50, 'mouth'], [.74, 'mouth', null, [.004, -.006, 0]], [1, 'hang']], face: [[0], [.18, .04, 1, -.3, .1, .2], [.44, .05, .1, .1, .35, .1], [1]], hip: [[0], [.18, -.01, -.026, 0, .03, -.04, -.02], [.46, -.022, -.060, 0, .05, .04, -.03], [1]], mod: (ph, S) => mutter(S, ph, 2.5, .8 * hill(ph, .48, .56, .80, .92)) }),
    leave: a({ touch: 'l', G: { ...TG, dur: .84, stride: 1.20, lean: .15, curl: .20, gaze: .22 }, cycles: 4, look: [[0, .26, .06, 0], [.24, .24, -.08, -.04], [.31, .04, 1.05, .06], [.41, .03, 1.10, .06], [.47, .24, .04, 0], [.62, .04, -.50, -.04], [.70, .06, -.45, -.04], [.77, .28, 0, .02]], tor: [[0, 0, 0, 0, 0], [.33, -.02, .26, -.03, 0], [.50, .02, 0, 0, .03]], L: [[0, 'hugA'], [.5, 'hugA', null, [0, .008, 0]]], face: [[0, .06, .2, .1, .15, .1], [.33, ...WIDE], [.50, .05, .1, .2, .2, .2]], mod: (ph, S) => mutter(S, ph, 3.36, .9 * (1 - hill(ph, .26, .31, .44, .50))) }),
    thanks: a({ touch: true, dur: 1.9, once: true, blink: [.30, .52], // three quick bows from the neck, hands clasped, already half gone
      L: [[0, 'hang'], [.16, 'tuck', 'grab', [-.05, .06, .03]], [.74, 'tuck', 'grab', [-.05, .07, .04]], [1, 'hang']], R: [[0, 'hang'], [.16, 'tuck', 'grab', [-.045, .055, .075]], [.74, 'tuck', 'grab', [-.045, .065, .085]], [1, 'hang']], look: [[0], [.14, -.04, 0, .06], [.24, .34, 0, .06], [.33, -.02, .02, .02], [.42, .32, .02, -.04], [.51, 0, 0, -.04], [.60, .28, -.04, 0], [.72, .02, -.10, .04], [1]], tor: [[0], [.24, .24, 0, 0, .20], [.33, .12, 0, 0, .14], [.42, .24, .02, 0, .20], [.51, .13, .02, 0, .14], [.60, .22, -.02, 0, .19], [.74, .11, -.04, 0, .13], [1]], hip: [[0], [.24, -.01, -.062, -.01, .06, 0, 0], [.33, -.01, -.042, -.01, .05, 0, 0], [.42, -.01, -.062, -.02, .06, 0, 0], [.60, -.01, -.060, -.03, .06, 0, 0], [1]], face: [[0], [.16, .06, 1, -.4, 0, .3], [.70, .06, 1, -.4, 0, .4], [1]] }),
    flinch: a({ touch: 'l', dur: .95, once: true, calm: true, blink: [.08], steps: [[1, .04, .20, -.160, -.10, -.40, .06], [1, .70, .90, ...F[1], .04]], look: [[0], [.10, .28, .46, .20], [.26, .20, .50, .20], [.48, .0, -.05, .08], [.74, .02, -.02, .06], [1]], tor: [[0], [.12, .24, .30, .12, .26], [.28, .22, .30, .11, .25], [.56, .12, .06, .02, .18], [1]], hip: [[0], [.12, -.04, -.120, -.07, .08, .10, -.03], [.30, -.04, -.115, -.08, .07, .10, -.03], [.60, -.02, -.07, -.03, .05, .02, -.02], [1]], shrug: [[0], [.10, .060, .064], [.32, .052, .055], [1]], face: [[0], [.10, .34, .3, .4, 1, 1], [.34, .26, 1, 0, 0, 0], [.70, ...WIDE], [1]], L: [[0, 'hang'], [.12, 'cover', null, [.05, -.04, .06]], [.32, 'cover', null, [.06, -.08, .08]], [.64, 'tuck'], [1, 'hang']], R: [[0, 'hang'], [.13, 'stop', null, [.04, .06, -.02]], [.34, 'stop', null, [.05, .02, -.02]], [.64, 'tuck', null, [.02, .03, 0]], [1, 'hang']] }),
    cower: a({ touch: true, dur: 2.6, feet: [[.100, .02, .20], [-.110, .08, -.26]], heel: [[0, .52, .40]], hip: [[0, 0, -.440, -.06, .16, .06, 0], [.5, .008, -.446, -.064, .17, .06, 0]], tor: [[0, .50, .05, .03, .34], [.5, .54, .05, .03, .36]], look: [[0, .74, .05, .05], [.40, .78, .05, .05], [.50, .36, .12, .10], [.58, .36, .12, .10], [.66, .76, .05, .05]], shrug: [[0, .050, .050]], face: [[0, .16, .6, 0, .9, .8], [.50, .30, 1, -.2, 0, 0], [.66, .16, .6, 0, .9, .8]], L: [[0, 'cover'], [.5, 'cover', null, [0, .008, -.004]]], R: [[0, 'cover', null, [.02, .035, .018]], [.5, 'cover', null, [.024, .044, .014]]], mod: (ph, S) => { S.tor[2] += .012 * Math.sin(TAU * 19 * ph); S.hip[0] += .004 * Math.sin(TAU * 17 * ph); } }),
    flee: a({ G: { ...TG, dur: .60, stride: 2.05, reach: .36, off: .43, flat: .05, rise: .22, strike: .12, push: 1.10, lift: .17, lean: .26, curl: .13, gaze: .02, arm: .74, bend: .30, chest: .17, yaw: .15, roll: .03, track: .040, nod: .035, limp: 0, skew: 0, knee: .955, float: 0, drop: .01, hand: 'spread' }, cycles: 3, look: [[0, .02, 0, 0], [.36, .02, -.05, 0], [.48, 0, -.80, .05], [.60, 0, -.75, .05], [.72, .02, .05, 0]], face: [[0, .45, 1, 0, 0, 0]] }),
    fall: a({ touch: true, dur: 1.9, once: true, ends: 'dead', free: true, calm: true, blink: [], steps: [[1, .08, .18, -.130, -.20, -.34, .08], [0, .20, .30, .110, -.18, .14, .06], [0, .48, .62, .120, .330, .20, .12], [1, .58, .70, -.130, .100, -.16, .04]], // spun half round, one leg slides out from under him
      hip: [[0], [.07, -.03, -.05, -.06, -.06, .20, -.03], [.20, .02, -.09, -.16, -.10, .30, .04], [.34, -.01, -.16, -.22, .04, .10, -.05], [.48, 0, -.38, -.28, -.10, 0, -.04], [.60, 0, -.66, -.38, -.60, -.08, -.04], [.70, 0, -.728, -.44, -1.28, -.12, -.04], [.76, 0, -.720, -.44, -1.52, -.12, -.04], [.82, ...TWIT_DOWN.hip], [1, ...TWIT_DOWN.hip]], tor: [[0], [.07, .10, .40, .08, .22], [.20, -.08, .20, -.06, .10], [.36, .26, -.10, .08, .22], [.50, .32, -.08, .02, .30], [.62, .26, -.06, -.02, .30], [.72, .04, -.06, -.04, .14], [.78, -.06, -.06, -.04, .04], [.86, ...TWIT_DOWN.tor], [1, ...TWIT_DOWN.tor]], look: [[0], [.07, -.16, .50, .20], [.20, -.20, .20, -.16], [.36, .24, 0, .10], [.52, .20, -.05, 0], [.64, -.36, -.15, -.05], [.73, -1.35, -.30, -.12], [.80, -2.16, -.36, -.12], [.87, ...TWIT_DOWN.look], [1, ...TWIT_DOWN.look]], face: [[0], [.06, .70, 1, 0, 0, 0], [.40, .40, 1, 0, .1, 0], [.70, .40, .4, 0, .7, 0], [.86, ...TWIT_DOWN.face], [1, ...TWIT_DOWN.face]],
      L: [[0, 'hang'], [.08, 'out', null, [-.02, .22, .06]], [.24, 'out', null, [.0, .10, -.04]], [.42, 'out', null, [-.04, -.08, .10]], [.66, 'lieA', null, [.02, .04, .20]], [.80, 'lieA', null, [0, 0, .012]], [.86, 'lieA'], [1, 'lieA']], R: [[0, 'hang'], [.10, 'arm', 'claw', [.05, 0, .02]], [.50, 'arm', 'claw', [.06, -.06, .02]], [.78, 'lieB', null, [0, .02, .03]], [.88, 'lieB'], [1, 'lieB']], mod: FIN.flatFeet(D, .62, .78) }),
    dead: a({ touch: true, dur: 4, still: true, free: true, calm: true, blink: [], feet: TWIT_DOWN.feet, hip: [[0, ...TWIT_DOWN.hip]], tor: [[0, ...TWIT_DOWN.tor]], look: [[0, ...TWIT_DOWN.look]], face: [[0, ...TWIT_DOWN.face]], L: [[0, 'lieA']], R: [[0, 'lieB']], mod: (ph, S) => { S.breath = 0; FIN.flatFeet(D, -2, -1)(ph, S); } }),

    // ── signature
    /** Crouched, round and round you. Walk him along a circle turning LEFT, about 1.3 m from its centre: you are at the centre, on his left. circleR is the mirror image. */
    circle: a({ G: CROUCH, cycles: 4, look: [[0, -.04, 1.05, .16], [.30, -.06, 1.10, .22], [.50, -.04, 1.05, -.02], [.80, -.02, 1.08, .06]], tor: [[0, 0, .36, -.08, 0], [.30, .04, .42, -.12, .02], [.60, 0, .36, -.06, 0]], face: [[0, ...WIDE], [.30, ...KEEN], [.60, .14, 1, -.1, 0, 0], [.80, ...KEEN]], L: [[0, 'out', 'claw', [-.12, -.02, .10]], [.25, 'out', 'spread', [-.06, .06, .12]], [.5, 'out', 'claw', [-.14, -.04, .08]], [.75, 'out', 'claw', [-.10, .02, .14]]], R: [[0, 'tuck'], [.4, 'tuck', 'spread', [-.02, .03, .05]], [.7, 'tuck']] }),
    scratch: a({ touch: 'r', dur: 3.6, home: true, // neck, in bursts; then he looks at the nails
      R: [[0, 'hang'], [.12, 'neck', null, [.02, -.02, .02]], [.16, 'neck'], [.66, 'neck'], [.76, 'show', 'claw', [.02, .04, .0]], [.86, 'show', 'spread', [.02, .05, .01]], [.97, 'hang']], look: [[0], [.16, .10, .20, -.26], [.40, .04, .26, -.32], [.50, .02, .05, -.24], [.64, .08, .24, -.30], [.76, .42, -.10, .05], [.88, .36, -.10, .02]], tor: [[0], [.18, .11, .06, .08, .15], [.62, .13, .06, .10, .16], [.80, .15, -.02, 0, .18]], shrug: [[0], [.18, .024, .050], [.64, .024, .054], [.8, .02, .02]], face: [[0], [.20, .10, .2, .3, .55, .6], [.42, .20, .5, .2, .30, .8], [.52, ...WIDE], [.62, .12, .1, .4, .6, .6], [.80, ...KEEN]],
      mod: (ph, S) => { const k = hill(ph, .15, .18, .40, .44) + hill(ph, .50, .53, .62, .66), s = Math.sin(TAU * 22 * ph); S.R[1] += .020 * k * s; S.R[2] += .008 * k * s; for (let i = 13; i < 17; i++) S.R[i] += .13 * k * s; S.look[2] += .012 * k * s; } }),
    freeze: a({ dur: 2.8, once: true, calm: true, blink: [], hit: .10, // nothing moves, not even the breath, except the eyes; then it all lets go
      look: [[0], [.07, .06, .10, 0], [.10, -.06, -.12, .10], [.74, -.06, -.12, .10], [.80, .06, .04, -.06], [1]], eye: [[0], [.12, 0, 0], [.26, 0, 0], [.29, -.06, .44], [.44, -.06, .44], [.47, 0, -.44], [.62, 0, -.44], [.65, 0, 0], [1]], tor: [[0], [.06, .12, .10, .02, .14], [.10, .06, .04, .03, .10], [.74, .06, .04, .03, .10], [.82, .20, .02, 0, .22], [1]], hip: [[0], [.10, .02, -.070, .02, .04, .03, .01], [.74, .02, -.070, .02, .04, .03, .01], [.82, 0, -.095, .02, .05, 0, 0], [1]], face: [[0], [.10, .14, 1, 0, 0, 0], [.74, .14, 1, 0, 0, 0], [.82, .30, .3, -.1, .5, 0], [1]], shrug: [[0], [.10, .044, .040], [.74, .044, .040], [.84, -.006, -.008], [1]], L: [[0, 'hang'], [.10, 'out', 'claw', [-.10, -.04, .06]], [.74, 'out', 'claw', [-.10, -.04, .06]], [.88, 'hang'], [1, 'hang']], R: [[0, 'hang'], [.10, 'tuck', 'spread', [.03, .06, .06]], [.74, 'tuck', 'spread', [.03, .06, .06]], [.88, 'hang'], [1, 'hang']], mod: (ph, S) => { S.breath *= 1 - hill(ph, .06, .10, .74, .78); } }),
    dart: a({ dur: 1.5, once: true, calm: true, hit: .31, hand: { side: 'R', y: 1.47, z: .72 }, blink: [.70], steps: [[1, .16, .30, -.070, .30, -.06, .05], home(1, .46, .62, .06)], // the hand is at your eyes before you have seen it leave; it stops a finger's width short, and flees
      look: [[0], [.18, .06, .20, .10], [.31, -.02, -.02, -.12], [.40, -.02, 0, -.10], [.56, .06, -.05, .16], [.82, .03, 0, .10], [1]], eye: [[0], [.12, .04, -.30], [.24, 0, 0], [1]], hip: [[0], [.17, -.03, -.090, -.05, .06, -.10, -.02], [.31, .01, -.110, .20, .16, .14, .02], [.38, .01, -.100, .19, .15, .13, .02], [.58, -.03, -.090, -.06, .02, -.06, -.02], [.80, -.02, -.060, -.02, .04, -.05, -.02], [1]], tor: [[0], [.17, .16, -.18, -.03, .18], [.31, .30, .30, .06, .10], [.38, .28, .27, .05, .10], [.56, .04, -.14, .02, .14], [1]], face: [[0], [.18, ...KEEN], [.31, .24, 1, 0, 0, 0], [.42, ...WIDE], [.60, .05, .3, .3, .1, .6], [1]],
      R: [[0, 'hang'], [.18, 'tuck', 'claw', [.05, .06, -.06]], [.305, 'dart', 'spread', [0, 0, .09]], [.35, 'dart', 'claw', [0, .004, .085]], [.41, 'dart', 'claw', [0, .010, .080]], [.54, 'tuck', 'fist', [.02, .10, -.06]], [.80, 'tuck', 'fist', [.01, .04, -.02]], [1, 'hang']], L: [[0, 'hang'], [.18, 'tuck'], [.31, 'out', 'claw', [-.06, 0, -.14]], [.58, 'tuck', null, [0, .02, 0]], [1, 'hang']] }),
    mutter: a({ touch: true, dur: 5.0, home: true, // both sides of an argument; the hands take turns
      look: [[0], [.10, .34, .40, .10], [.36, .38, .46, .14], [.44, .22, -.36, -.14], [.70, .26, -.42, -.18], [.78, -.02, 0, .02], [.88, -.02, 0, .04]], tor: [[0], [.12, .14, .16, .02, .19], [.36, .15, .18, .03, .20], [.46, .12, -.14, -.02, .17], [.70, .13, -.16, -.03, .18], [.80, .08, .02, 0, .10]], L: [[0, 'hang'], [.12, 'tuck', 'flat', [.05, 0, .06]], [.18, 'tuck', 'flat', [.09, -.05, .10]], [.24, 'tuck', 'flat', [.05, 0, .06]], [.31, 'tuck', 'flat', [.10, -.06, .10]], [.46, 'tuck', 'loose', [.02, -.04, 0]], [.82, 'tuck', 'spread', [.03, .04, .05]], [.96, 'hang']], R: [[0, 'hang'], [.14, 'tuck', 'loose', [.02, -.04, 0]], [.44, 'tuck', 'point', [.04, .05, .06]], [.50, 'tuck', 'point', [.05, -.03, .10]], [.56, 'tuck', 'point', [.04, .05, .06]], [.63, 'tuck', 'point', [.05, -.04, .11]], [.80, 'mouth', 'point', [0, -.01, .02]], [.88, 'mouth', 'point', [0, -.01, .02]], [.97, 'hang']], face: [[0], [.12, .06, .4, .4, .1, .3], [.44, .06, .9, -.2, 0, 0], [.72, .06, .8, -.1, 0, .1], [.80, ...WIDE]], mod: (ph, S) => mutter(S, ph, 5, 1.1 * hill(ph, .08, .14, .68, .76)) }),
    count: a({ touch: true, dur: 4.0, home: true, // counts on his fingers, loses count, starts again
      L: [[0, 'hang'], [.12, 'slate', 'fist'], [.20, 'slate', 'point', [0, .008, 0]], [.32, 'slate', 'two', [0, .008, 0]], [.44, 'slate', 'three', [0, .010, 0]], [.54, 'slate', 'spread', [0, .012, 0]], [.66, 'slate', 'spread', [0, .012, 0]], [.72, 'slate', 'fist'], [.80, 'slate', 'point', [0, .008, 0]], [.96, 'hang']], R: [[0, 'hang'], [.13, 'tap', null, [.03, .03, .02]], [.18, 'tap', null, [0, .01, 0]], [.24, 'tap', null, [.03, .04, .02]], [.30, 'tap', null, [-.008, .014, -.012]], [.36, 'tap', null, [.03, .045, .02]], [.42, 'tap', null, [-.014, .016, -.026]], [.48, 'tap', null, [.03, .045, .02]], [.53, 'tap', null, [-.018, .010, -.040]], [.64, 'mouth', 'point', [.03, -.02, .03]], [.74, 'tap', null, [.03, .03, .02]], [.80, 'tap', null, [0, .01, 0]], [.95, 'hang']],
      look: [[0], [.14, .50, .06, .05], [.52, .54, .02, -.06], [.60, -.12, .30, .16], [.68, -.16, .34, .20], [.76, .48, .06, 0], [.88, .02, 0, -.12]], tor: [[0], [.16, .16, .03, 0, .22], [.54, .17, .02, 0, .23], [.64, .02, .10, .03, .08], [.78, .16, .03, 0, .22]], face: [[0], [.16, .05, .1, .4, .25, .5], [.54, .05, .1, .5, .25, .6], [.64, .10, .8, .5, .1, .4], [.90, ...WIDE]], mod: (ph, S) => mutter(S, ph, 4, .55 * hill(ph, .14, .20, .52, .58)) }),
    hoodPull: a({ touch: true, dur: 1.8, once: true, blink: [.48], // collar or hood dragged forward with both hands, and he looks out from under it
      L: [[0, 'hang'], [.22, 'hood', 'claw', [.02, 0, -.03]], [.30, 'hood', 'grab', [.01, .01, -.02]], [.44, 'hood', 'grab', [-.02, -.035, .025]], [.62, 'hood', 'grab', [-.02, -.03, .022]], [.72, 'hood', 'spread', [.04, -.05, .05]], [1, 'hang']], R: [[0, 'hang'], [.24, 'hood', 'claw', [.02, 0, -.03]], [.32, 'hood', 'grab', [.01, .01, -.02]], [.45, 'hood', 'grab', [-.02, -.040, .025]], [.62, 'hood', 'grab', [-.02, -.035, .022]], [.74, 'hood', 'spread', [.04, -.05, .05]], [1, 'hang']], look: [[0], [.22, .10, 0, 0], [.45, .40, 0, 0], [.56, .36, 0, .04], [.68, .16, .02, .10], [1]], eye: [[0], [.52, 0, 0], [.60, -.30, 0], [.72, -.16, 0], [1]], tor: [[0], [.24, .06, 0, 0, .12], [.46, .20, 0, 0, .26], [.66, .17, .02, 0, .22], [1]], shrug: [[0], [.40, .052, .050], [.66, .044, .042], [1]], face: [[0], [.30, .05, .2, .2, .2, .3], [.60, .04, .1, .6, .05, .5], [1]] }),
    /** He sees something over your shoulder. Look, he says with one finger; when you do, he has already forgotten it. */
    behindYou: a({ dur: 2.8, once: true, hit: .30, hand: { side: 'R', y: 1.42, z: .68 }, blink: [.86], look: [[0], [.12, .04, .02, .06], [.17, -.10, -.18, 0], [.40, -.12, -.20, -.04], [.52, .0, .02, -.04], [.60, -.12, -.20, 0], [.74, -.10, -.18, .02], [.82, .10, .24, .08], [1]], eye: [[0], [.11, -.10, -.30], [.20, 0, 0], [.44, 0, 0], [.48, .10, .20], [.55, 0, .12], [.60, 0, 0], [1]], tor: [[0], [.18, -.04, -.04, 0, .02], [.30, .14, .16, .04, .10], [.44, .10, .10, .03, .09], [.62, .16, .20, .05, .10], [.80, .12, .08, .01, .15], [1]], hip: [[0], [.18, -.02, -.055, -.06, -.02, -.05, -.02], [.31, 0, -.080, .03, .06, .06, .02], [.62, .01, -.085, .05, .07, .08, .03], [.80, -.01, -.050, 0, .04, -.02, -.01], [1]], face: [[0], [.17, .20, 1, 0, 0, 0], [.42, .28, 1, -.1, 0, 0], [.74, .22, 1, 0, 0, 0], [.84, .05, .1, .1, .2, .1], [1]],
      R: [[0, 'hang'], [.18, 'tuck', 'spread', [.03, .06, -.02]], [.295, 'there'], [.36, 'there', null, [0, -.012, -.02]], [.50, 'there', null, [.01, -.03, -.05]], [.60, 'there', null, [0, .03, .06]], [.74, 'there', null, [0, .02, .05]], [.84, 'tuck', 'loose'], [1, 'hang']], L: [[0, 'hang'], [.20, 'mouth', 'claw', [.04, -.03, .04]], [.72, 'mouth', 'claw', [.04, -.04, .04]], [.88, 'hang'], [1, 'hang']] }),
    rock: a({ touch: true, dur: 3.2, feet: [[.085, .05, .10], [-.090, .08, -.14]], heel: [[0, .16, .10], [.5, .46, .40]], // down on his heels, arms round his shins, to and fro
      hip: [[0, 0, -.470, -.17, .10, .02, 0], [.5, .006, -.445, -.08, .26, .02, .01]], tor: [[0, .36, .02, .02, .30], [.5, .46, .04, .03, .34]], look: [[0, .20, .10, .04], [.30, .30, .12, .06], [.5, .46, .06, .02], [.80, .30, -.08, 0]], L: [[0, 'shin'], [.5, 'shin', null, [0, -.03, .01]]], R: [[0, 'shin', null, [.01, -.070, .020]], [.5, 'shin', null, [.01, -.100, .030]]], shrug: [[0, .036, .034]], face: [[0, .06, .6, -.2, .15, .1], [.5, .06, .3, 0, .45, .3]], mod: (ph, S) => mutter(S, ph, 3.2, .6) }),
    dropGrab: a({ dur: 3.0, once: true, hit: .34, blink: [.60], // something small escapes him; he is on it like a cat, twice, and it goes under the arm. Use a coin or crumpled paper at .40 m ahead
      heel: [[0], [.24, 0, 0], [.28, 0, .26], [.34, .16, .44], [.66, .14, .42], [.73, 0, .20], [.80, 0, 0], [1]], steps: [[0, .14, .28, .130, .16, .20, .05], [0, .74, .88, ...F[0], .05]], hip: [[0], [.12, -.02, -.020, -.03, .02, -.05, -.02], [.24, .01, -.260, .02, .20, .02, .01], [.33, .02, -.430, .06, .34, .04, .02], [.42, .02, -.400, .04, .32, .02, .01], [.52, .0, -.435, .07, .36, .06, .02], [.64, 0, -.400, .03, .26, .02, .01], [.80, -.01, -.080, 0, .07, -.02, -.01], [1]], tor: [[0], [.10, .02, .05, 0, .06], [.24, .34, .06, 0, .28], [.33, .52, .14, .04, .34], [.42, .46, -.10, .02, .32], [.52, .54, .16, .04, .34], [.64, .30, .04, 0, .30], [.82, .16, .02, 0, .22], [1]],
      look: [[0], [.10, .50, -.10, 0], [.24, .86, 0, 0], [.33, .90, .02, 0], [.40, .86, -.18, .06], [.46, .84, .22, -.04], [.52, .90, .02, 0], [.60, .30, .0, -.10], [.66, .02, .02, -.16], [.80, .04, -.02, -.10], [1]], face: [[0], [.10, .30, 1, 0, 0, 0], [.34, .12, .2, .5, 0, .3], [.60, ...KEEN], [.70, .04, 0, .8, .1, .6], [1]], R: [[0, 'hang'], [.10, 'out', 'spread', [-.14, 0, .06]], [.24, 'floor', 'spread', [.04, .20, 0]], [.33, 'floor', null, [0, -.04, 0]], [.36, 'floor', 'fist', [0, -.02, -.01]], [.41, 'floor', 'spread', [.05, .06, -.02]], [.51, 'floor', null, [-.02, -.04, .02]], [.54, 'floor', 'fist', [-.02, -.02, 0]], [.66, 'tuck', 'fist', [-.02, .02, -.02]], [.86, 'tuck', 'fist', [-.04, 0, -.04]], [1, 'hang']], L: [[0, 'hang'], [.24, 'out', 'spread', [-.08, .06, -.02]], [.34, 'floor', 'spread', [.11, -.02, -.04]], [.42, 'floor', 'claw', [.13, -.02, .04]], [.54, 'floor', 'spread', [.09, -.02, -.06]], [.68, 'tuck', 'fist', [0, .05, .03]], [.86, 'tuck', 'fist', [-.02, .03, 0]], [1, 'hang']] }),
    hopAside: a({ dur: 1.3, once: true, calm: true, hit: .24, steps: [[0, .10, .24, .330, .02, .22, .13], [1, .16, .31, .110, .04, -.20, .15], [1, .56, .70, ...F[1], .06], [0, .72, .88, ...F[0], .06]], // both feet, .24 m to his left and back, landing low with the arms out
      hip: [[0], [.08, -.03, -.105, 0, .08, -.02, -.04], [.18, .13, -.020, 0, .02, .03, .04], [.29, .230, -.150, 0, .10, 0, -.02], [.40, .210, -.100, 0, .08, 0, 0], [.52, .200, -.100, 0, .08, -.02, .01], [.72, .06, -.050, 0, .05, -.04, -.02], [1]], tor: [[0], [.09, .20, 0, .06, .16], [.20, .02, 0, -.10, .06], [.30, .24, 0, .06, .18], [.46, .16, -.10, .02, .16], [1]], look: [[0], [.10, .06, .10, -.08], [.28, .0, -.24, .10], [.50, -.02, -.28, .18], [.80, .03, -.05, .04], [1]], face: [[0], [.18, .24, 1, 0, 0, 0], [.34, ...KEEN], [.56, ...WIDE], [1]], L: [[0, 'hang'], [.09, 'tuck'], [.21, 'out', null, [-.02, .14, 0]], [.32, 'out', null, [-.02, -.04, .04]], [.60, 'tuck'], [1, 'hang']], R: [[0, 'hang'], [.09, 'tuck'], [.21, 'out', null, [-.04, .16, 0]], [.32, 'out', null, [0, .0, .06]], [.60, 'tuck', null, [.02, .03, 0]], [1, 'hang']] }),
    /** Creeps in from the side of your eye, nose first, breathing you in, and sinks back again. */
    sniff: a({ dur: 3.0, once: true, blink: [.74], steps: [[1, .12, .30, -.080, .27, -.12, .035], home(1, .66, .80)], hip: [[0], [.16, -.02, -.050, -.02, .04, -.05, -.02], [.42, .02, -.060, .20, .15, .05, .02], [.56, .02, -.066, .215, .16, .05, .02], [.70, -.02, -.070, .02, .03, -.03, -.02], [1]], tor: [[0], [.18, .10, 0, 0, .12], [.44, .36, .06, .07, .10], [.50, .33, .06, .07, .06], [.56, .37, .06, .07, .09], [.70, .05, -.05, 0, .10], [1]], look: [[0], [.18, .02, .06, .08], [.44, -.14, 0, .24], [.50, -.20, 0, .24], [.56, -.14, 0, .26], [.70, .08, .04, -.10], [1]], face: [[0], [.40, .03, .4, .2, .45, .3], [.50, .02, .6, .1, .62, .5], [.60, ...WIDE], [.76, .05, .1, .4, .1, .6], [1]], L: [[0, 'hang'], [.40, 'tuck', 'claw', [.03, 0, -.02]], [.74, 'tuck'], [1, 'hang']], R: [[0, 'hang'], [.42, 'tuck', 'claw', [.03, .02, -.02]], [.74, 'tuck', null, [.01, .03, 0]], [1, 'hang']] }),
  };
  // ── other takes: his nerves never run the same course twice
  const again = (name, more) => a({ fps: 18, ...book.get(c[name]), as: name, ...more }), flipped = (name, more) => mirror(c[name], { as: c[name].as || name, ...more });
  Object.assign(c, {
    stand2: a({ as: 'stand', dur: 5.2, fps: 18, home: true, hip: [[0], [.14, .016, -.044, .004, .05, .03, .020], [.40, .020, -.040, 0, .04, .05, .026], [.55, -.020, -.046, 0, .05, -.02, -.026], [.84, -.016, -.040, 0, .04, -.04, -.024]], look: [[0], [.10, .12, -.42, -.02], [.20, .10, -.40, .04], [.25, -.04, .10, .10], [.46, -.02, .06, .12], [.52, .20, .55, .02], [.74, .16, .52, -.04], [.80, .04, .02, -.08]], tor: [[0], [.14, .12, -.14, -.02, .14], [.30, .09, .02, 0, .13], [.56, .13, .16, .03, .15], [.82, .10, .04, .02, .13]], heel: [[0, 0, 0], [.30, 0, 0], [.34, .18, 0], [.38, .02, 0], [.42, .17, 0], [.46, .02, 0], [.50, .15, 0], [.54, 0, 0]], R: [[0, 'hang'], [.22, 'hang', 'spread', [.02, .04, .04]], [.30, 'hang', 'fist', [.01, .03, .02]], [.60, 'hang', 'relax', [.02, .02, .05]], [.90, 'hang']] }),
    idle4: a({ dur: 5.4, fps: 18, home: true, touch: true, // breath into cupped hands, rubbed warm, and again
      L: [[0, 'hang'], [.12, 'breath', null, [.02, -.05, .03]], [.18, 'breath'], [.44, 'breath', null, [0, .006, -.004]], [.52, 'breath', 'flat', [-.030, -.120, .030]], [.76, 'breath', 'flat', [-.030, -.130, .034]], [.92, 'hang']], R: [[0, 'hang'], [.13, 'breath', null, [.02, -.05, .03]], [.19, 'breath'], [.44, 'breath', null, [0, .006, -.004]], [.52, 'breath', 'flat', [-.026, -.120, .034]], [.76, 'breath', 'flat', [-.026, -.130, .038]], [.90, 'hang']],
      shrug: [[0], [.18, .040, .038], [.46, .044, .044], [.60, .020, .018], [.84, .024, .018]], tor: [[0], [.18, .16, .02, 0, .20], [.46, .19, .03, 0, .22], [.60, .10, -.05, .02, .15]], look: [[0], [.18, .28, .02, .02], [.42, .32, 0, -.02], [.54, .08, -.40, -.06], [.72, .06, -.46, -.04], [.86, .06, .04, -.04]], face: [[0], [.18, .30, .3, .1, .4, .3], [.44, .24, .2, .1, .5, .4], [.56, .05, .7, 0, 0, .1]],
      mod: (ph, S) => { const k = hill(ph, .50, .56, .72, .78), s = Math.sin(TAU * 20 * ph); S.L[2] += .022 * k * s; S.R[2] -= .022 * k * s; } }),
    idle5: a({ dur: 4.8, fps: 18, home: true, touch: true, // pats himself down for something he had a moment ago
      L: [[0, 'hang'], [.10, 'pocket', 'flat', [.05, .02, .03]], [.14, 'pocket', 'flat'], [.18, 'pocket', 'flat', [.05, .03, .03]], [.30, 'tuck', 'flat', [.03, .06, -.03]], [.35, 'tuck', 'flat', [.03, .09, -.05]], [.42, 'tuck', 'flat', [.05, .05, 0]], [.60, 'pocket', null, [.05, .03, .02]], [.66, 'pocket'], [.82, 'pocket', null, [0, -.014, 0]], [.94, 'hang']], R: [[0, 'hang'], [.15, 'pocket', 'flat', [.05, .02, .03]], [.20, 'pocket', 'flat'], [.25, 'pocket', 'flat', [.05, .03, .03]], [.44, 'tuck', 'flat', [.05, .05, 0]], [.49, 'tuck', 'flat', [.03, .09, -.05]], [.56, 'pocket', null, [.05, .03, .02]], [.63, 'pocket'], [.84, 'pocket', null, [0, -.014, 0]], [.96, 'hang']],
      look: [[0], [.12, .55, .24, .06], [.22, .58, -.22, -.06], [.36, .50, .10, .04], [.50, .44, -.06, 0], [.62, -.10, .16, .16], [.80, -.12, .10, -.12], [.92, .04, 0, -.06]], tor: [[0], [.13, .18, .08, .03, .20], [.22, .18, -.08, -.03, .20], [.45, .15, 0, 0, .18], [.66, .05, .06, .02, .09]], face: [[0], [.14, .08, .1, .5, .2, .4], [.50, .10, .3, .4, .1, .3], [.64, .14, 1, -.1, 0, 0], [.84, .06, .5, .2, 0, .3]] }),
    sneeze: a({ dur: 2.4, fps: 22, once: true, touch: 'r', hit: .46, blink: [.40, .47, .66], // it builds, it hangs in the air, and it bends him double
      R: [[0, 'hang'], [.26, 'nose', 'claw', [.06, -.05, .06]], [.42, 'nose', null, [.03, 0, .03]], [.47, 'nose', 'fist'], [.60, 'nose', 'fist'], [.74, 'nose', null, [.10, -.04, .02]], [.90, 'hang'], [1, 'hang']], look: [[0], [.20, -.10, .06, .02], [.40, -.36, .08, .06], [.47, .52, .04, 0], [.58, .44, .04, .02], [.76, .06, -.06, -.12], [1]], tor: [[0], [.38, -.06, .02, 0, -.04], [.47, .40, -.10, -.03, .34], [.60, .30, -.08, -.02, .28], [.80, .09, 0, 0, .13], [1]], hip: [[0], [.38, -.01, -.030, -.03, .01, -.03, -.02], [.47, -.01, -.110, -.02, .10, -.03, -.01], [1]], face: [[0], [.24, .20, .7, -.1, .3, .2], [.42, .55, 1, -.1, .75, .4], [.47, .10, 0, .5, 1, 1], [.60, .10, .2, .2, .7, .5], [.74, .12, .8, 0, 0, 0], [1]], shrug: [[0], [.40, .050, .050], [.48, .010, .010], [1]] }),
    glanceBack: a({ dur: 1.9, fps: 20, once: true, blink: [.74], look: [[0], [.12, .02, 1.02, .08], [.26, .02, 1.10, .10], [.32, .06, .20, -.06], [.42, .02, 1.12, .04], [.58, .04, 1.05, .12], [.72, .06, -.04, -.10], [1]], tor: [[0], [.16, .10, .34, .03, .12], [.34, .11, .24, .02, .13], [.44, .10, .38, .03, .12], [.60, .10, .34, .03, .12], [1]], face: [[0], [.14, ...WIDE], [.58, ...WIDE], [.74, ...KEEN], [1]], L: [[0, 'hang'], [.20, 'tuck', 'claw', [.04, .02, 0]], [.66, 'tuck'], [1, 'hang']] }),
    wallLean: a({ dur: 7, fps: 16, wall: .52, touch: true, feet: [[.100, .080, .16], [-.095, .020, -.28]], hip: [[0, 0, -.060, -.305, -.12, 0, .01], [.5, -.012, -.064, -.307, -.12, -.03, -.01]], tor: [[0, .04, -.02, 0, .10], [.40, .05, .05, .02, .11], [.75, .03, -.06, -.01, .10]], look: [[0, .12, .08, -.06], [.12, .04, .72, -.02], [.24, .06, .68, .06], [.30, .20, .10, .04], [.50, .30, .04, .08], [.58, .02, -.75, -.08], [.78, .04, -.70, -.02], [.86, .10, 0, -.10]], heel: [[0, 0, 0], [.32, 0, 0], [.36, 0, .20], [.40, 0, .03], [.44, 0, .20], [.48, 0, .03], [.52, 0, .18], [.56, 0, 0]], face: [[0, .05, .3, 0, .10, .1], [.14, ...KEEN], [.36, .05, .1, .1, .45, .1], [.60, ...WIDE]], L: [[0, 'pocket'], [.5, 'pocket', null, [.003, -.008, 0]]], R: [[0, 'hugA', null, [.01, 0, .01]], [.5, 'hugA', null, [.006, .008, .008]]] }),
    wallHand: a({ dur: 5.6, fps: 16, wall: .52, side: 'l', touch: 'l', hip: [[0, .030, -.046, 0, .05, .02, .030], [.5, .040, -.052, .010, .05, -.03, .036]], tor: [[0, .13, -.04, -.08, .15], [.45, .16, .04, -.10, .17], [.75, .12, -.10, -.08, .15]], look: [[0, .10, -.10, .02], [.20, .08, -.70, -.04], [.36, .10, -.64, .02], [.42, .02, .42, .08], [.60, .04, .46, .10], [.68, .44, .10, .04], [.86, .40, .04, 0]], face: [[0, .05, .3, 0, .1, .2], [.22, ...KEEN], [.44, ...WIDE], [.72, .06, .1, .1, .4, .2]], L: [[0, 'wall'], [.5, 'wall', null, [0, .006, .006]], [.66, 'wall', 'claw', [-.002, 0, .004]], [.72, 'wall', 'spread']], R: [[0, 'hang'], [.4, 'hang', 'fist', [.01, .03, .03]]] }),
    window: a({ dur: 5.0, fps: 16, touch: 'r', hip: [[0, -.01, -.056, -.030, .08, 0, -.02], [.4, .024, -.060, -.022, .09, .04, .02], [.7, -.024, -.056, -.028, .08, -.05, -.026]], tor: [[0, .20, .02, 0, .14], [.4, .21, .08, .03, .15], [.7, .20, -.08, -.03, .15]], look: [[0, .10, .04, -.04], [.20, .26, .30, .04], [.42, .10, .26, .10], [.50, .22, -.28, -.06], [.72, .04, -.24, -.12], [.88, .12, 0, .06]], face: [[0, .08, .6, 0, 0, .3], [.44, ...KEEN], [.72, .16, .8, 0, 0, .1]], R: [[0, 'shade'], [.5, 'shade', null, [.004, .010, 0]]], L: [[0, 'tuck'], [.5, 'tuck', 'claw', [.01, .01, .02]]] }),
    // on his way
    walk2: a({ G: { ...TG, dur: 1.04, stride: 1.16, lean: .10, curl: .18, gaze: .24, nod: .016, arm: .16, yaw: .09, limp: .04 }, as: 'walk', touch: true, cycles: 3, fps: 20, L: [[0, 'pocket'], [.5, 'pocket', null, [.003, -.006, 0]]], R: [[0, 'pocket'], [.5, 'pocket', null, [.003, -.006, 0]]], look: [[0, .26, .04, -.02], [.30, .24, -.06, .02], [.40, .02, -.62, -.04], [.52, .04, -.56, -.02], [.62, .28, .02, 0]], shrug: [[0, .030, .028], [.5, .036, .034]] }),
    walk3: a({ G: { ...TG, dur: .92, stride: 1.26, lean: .08, curl: .10, arm: .32, bend: .16, asym: -.1, yaw: .13, limp: .06, tilt: .03 }, as: 'walk', cycles: 4, fps: 20, look: [[0, -.06, .10, .04], [.14, -.18, .42, .08], [.28, -.20, .30, -.04], [.36, .10, 0, 0], [.52, .06, -.52, -.06], [.64, .04, -.50, .04], [.74, .10, .08, .02]], face: [[0, .08, .7, -.1, 0, 0], [.36, .05, .2, .1, .1, .1], [.55, ...KEEN]] }),
    hurry2: a({ G: { ...TG, dur: .70, stride: 1.34, reach: .335, off: .54, lean: .22, curl: .20, arm: .22, bend: .40, chest: .07, nod: .026, lift: .070, push: 1.05, gaze: .20, hand: 'fist' }, as: 'hurry', touch: 'l', cycles: 3, fps: 20, L: [[0, 'hugA', null, [.02, 0, .02]]], look: [[0, .22, 0, 0], [.34, .20, .06, .02], [.44, .04, .60, .04], [.56, .06, .50, .02], [.66, .24, 0, 0]], face: [[0, .16, .3, .1, .1, .2], [.46, ...WIDE]] }),
    walkSqueezeL: a({ G: { ...TG, stride: 1.16, arm: .08, lean: .08 }, touch: true, cycles: 2, fps: 20, tor: [[0, 0, -.42, -.03, 0], [.5, .01, -.46, -.04, .01]], look: [[0, .06, .10, 0], [.5, .06, -.22, -.04]], shrug: [[0, .034, .034]], L: [[0, 'hugA'], [.5, 'hugA', null, [0, .006, 0]]], R: [[0, 'pocket', null, [.004, .01, .03]]] }), // a shoulder turned away from whoever passes on his right
    /** In little rushes, both palms already held out in front of him, to show that they are empty. */
    approach2: a({ G: { ...TG, dur: .74, stride: 1.14, crouch: .040, lean: .15, curl: .15, lift: .070, skew: -.08, yaw: .12 }, as: 'approach', cycles: 3, fps: 20, look: [[0, .04, 0, .14], [.40, .02, -.05, .18], [.48, .06, .30, 0], [.58, .04, .02, -.12], [.86, .03, 0, -.10]], face: [[0, ...WIDE], [.46, .20, .5, .2, 0, .2], [.70, .10, 1, -.2, 0, 0]], L: [[0, 'tuck', 'flat', [.08, .04, .04]], [.35, 'tuck', 'spread', [.10, .06, .07]], [.70, 'tuck', 'flat', [.09, .02, .05]]], R: [[0, 'tuck', 'flat', [.08, .02, .05]], [.50, 'tuck', 'spread', [.11, .07, .06]], [.85, 'tuck', 'flat', [.08, .02, .05]]] }),
    leave2: a({ G: { ...TG, dur: .90, stride: 1.18, lean: .11, curl: .16, gaze: .10 }, as: 'leave', touch: 'r', cycles: 4, fps: 20, look: [[0, .12, 0, 0], [.18, .10, -.10, -.04], [.25, .02, -1.02, -.08], [.36, .04, -1.05, -.02], [.42, .20, .05, 0], [.66, .22, .20, .06], [.80, -.05, .10, .02]], tor: [[0, 0, 0, 0, 0], [.28, 0, -.26, .02, 0], [.46, .02, .02, 0, .02]], R: [[0, 'pocket'], [.5, 'pocket', null, [.003, -.006, 0]]], face: [[0, .06, .2, .2, .1, .3], [.28, .10, .1, .6, .05, .5], [.50, .06, .3, .1, .15, .1]], mod: (ph, S) => mutter(S, ph, 3.6, .6 * hill(ph, .44, .50, .90, .97)) }),
    follow2: again('follow', { look: [[0, .02, .20, 0], [.10, -.02, .92, .10], [.30, 0, 1.0, .22], [.38, .02, .94, -.06], [.50, .10, .10, 0], [.60, .06, .05, .04], [.68, -.02, .96, .14], [.90, .04, .60, .05]], L: [[0, 'tuck', null, [.03, .04, .02]], [.30, 'out', 'flat', [-.16, .02, .12]], [.44, 'out', 'cup', [-.14, .04, .14]], [.60, 'tuck'], [1, 'tuck', null, [.03, .04, .02]]], R: [[0, 'tuck'], [.70, 'mouth', 'point', [.02, -.03, .04]], [.84, 'mouth', 'point', [.02, -.04, .05]]] }),
    flee3: a({ G: { ...TG, dur: .58, stride: 1.95, reach: .35, off: .43, flat: .05, rise: .22, strike: .12, push: 1.10, lift: .15, crouch: .06, lean: .34, curl: .24, gaze: .12, arm: .60, bend: .30, chest: .13, yaw: .13, roll: .03, track: .050, nod: .03, limp: 0, skew: 0, knee: .955, float: 0, drop: .01, hand: 'fist' }, as: 'flee', touch: true, cycles: 3, fps: 22, L: [[0, 'cover', null, [.05, .02, .02]], [.5, 'cover', null, [.05, .03, .03]]], R: [[0, 'cover', null, [.07, .05, .03]], [.5, 'cover', null, [.07, .04, .02]]], look: [[0, .22, 0, 0], [.5, .26, -.06, .02]], face: [[0, .35, .8, 0, .2, .4]] }),
    // the hand
    beg4: again('beg', { warp: -.35, look: [[0, .04, 0, -.14], [.24, .0, .02, -.20], [.36, .10, -.42, -.04], [.50, .08, -.38, 0], [.58, -.04, 0, .16], [.84, .02, 0, .10]], face: [[0, .06, 1, -.3, 0, 0], [.38, ...KEEN], [.60, .16, .9, -.2, 0, .1]], L: [[0, 'tuck', 'flat', [.04, .02, .04]], [.5, 'tuck', 'cup', [.03, .05, .06]]] }),
    beg5: a({ as: 'beg2', dur: 3.2, fps: 20, hand: { side: 'both', y: 1.28, z: .50 }, feet: [[.095, .06, .12], [-.100, .00, -.18]], // both hands laid together like a bowl, lifted a little each time you look at them
      hip: [[0, 0, -.070, .03, .08, 0, 0], [.35, .010, -.085, .055, .09, .03, .01], [.70, -.012, -.074, .035, .08, -.03, -.01]], tor: [[0, .20, 0, 0, .18], [.35, .25, .04, .02, .19], [.70, .21, -.05, -.02, .18]], look: [[0, .02, 0, .06], [.30, -.04, .02, .16], [.44, .24, 0, .04], [.54, .22, 0, 0], [.66, -.04, -.02, -.16]], face: [[0, .08, 1, -.4, 0, 0], [.32, .22, 1, -.4, 0, .1], [.48, .06, .5, .1, .4, .1], [.68, .16, 1, -.3, 0, 0]],
      R: [[0, 'ask', 'cup', [.015, 0, .01]], [.32, 'ask', 'cup', [.015, .04, .06]], [.60, 'ask', 'cup', [.015, .0, .02]]], L: [[0, 'ask', 'cup', [.015, -.006, .01]], [.32, 'ask', 'cup', [.015, .034, .06]], [.60, 'ask', 'cup', [.015, -.006, .02]]] }),
    argue: a({ dur: 4.4, fps: 20, hand: { side: 'both', y: 1.30, z: .40 }, feet: [[.110, .02, .16], [-.100, .10, -.20]], // tells it all with his hands, and loses the thread halfway
      hip: [[0, 0, -.055, .02, .06, .02, .01], [.25, .024, -.070, .04, .07, .08, .024], [.50, -.024, -.060, .03, .06, -.05, -.022], [.75, 0, -.050, -.01, .04, 0, 0]], tor: [[0, .16, .04, .02, .16], [.25, .20, .14, .04, .17], [.50, .18, -.12, -.03, .17], [.72, .06, 0, 0, .10]], look: [[0, .02, 0, .10], [.22, 0, -.04, .18], [.46, .02, .06, -.16], [.60, .30, .40, .02], [.72, .28, .42, -.04], [.82, -.04, 0, .06]], face: [[0, .20, .8, 0, 0, 0], [.24, .30, .5, .4, 0, .2], [.48, .26, 1, -.1, 0, 0], [.64, .05, .1, .3, .3, .5], [.84, ...WIDE]],
      L: [[0, 'tuck', 'flat', [.06, .04, .06]], [.12, 'out', 'flat', [-.14, .06, .14]], [.24, 'tuck', 'spread', [.04, .08, .10]], [.38, 'out', 'flat', [-.12, .02, .12]], [.60, 'tuck', 'loose'], [.84, 'out', 'flat', [-.12, .0, .12]]], R: [[0, 'tuck', 'flat', [.04, .06, .08]], [.18, 'tuck', 'point', [.04, .10, .12]], [.30, 'out', 'flat', [-.14, .06, .14]], [.46, 'tuck', 'spread', [.02, .10, .12]], [.62, 'mouth', 'point', [.02, -.02, .02]], [.76, 'mouth', 'point', [.02, -.03, .03]], [.86, 'out', 'flat', [-.12, .02, .12]]], mod: (ph, S) => mutter(S, ph, 4.4, .9 * (1 - hill(ph, .56, .62, .76, .82))) }),
    // answers
    reject2: a({ as: 'reject', dur: 1.7, fps: 22, once: true, blink: [.30, .62], // shakes it off him like water, hands flat, never mind, never mind
      look: [[0], [.14, .12, -.26, .06], [.24, .12, .24, -.04], [.34, .12, -.22, .06], [.44, .12, .18, -.02], [.62, .22, .50, .06], [1]], tor: [[0], [.18, .06, -.08, 0, .10], [.40, .10, .06, 0, .14], [.64, .14, .18, .02, .18], [1]], hip: [[0], [.24, -.01, -.034, -.04, .02, -.03, -.02], [.64, -.02, -.040, -.02, .04, .06, -.026], [1]], L: [[0, 'hang'], [.16, 'stop', 'flat', [.08, -.10, -.06]], [.28, 'stop', 'flat', [.16, -.08, -.02]], [.40, 'stop', 'flat', [.08, -.10, -.05]], [.66, 'tuck'], [1, 'hang']], R: [[0, 'hang'], [.18, 'stop', 'flat', [.16, -.08, -.02]], [.30, 'stop', 'flat', [.08, -.10, -.06]], [.42, 'stop', 'flat', [.16, -.09, -.03]], [.66, 'tuck', null, [.02, .03, 0]], [1, 'hang']], face: [[0], [.20, .10, .8, .1, .2, .3], [.46, .06, .3, .3, .5, .4], [1]] }),
    rage2: a({ as: 'rage', dur: 2.4, fps: 22, once: true, touch: true, blink: [], hit: .20, // both fists into his own thighs, a look straight up, and he shakes it all out through the fingers
      hip: [[0], [.10, 0, -.030, -.02, .02, 0, 0], [.20, 0, -.120, .02, .12, .02, 0], [.32, 0, -.040, -.02, -.02, 0, 0], [.42, 0, -.110, .02, .11, -.02, 0], [.60, -.01, -.030, -.04, -.04, 0, 0], [1]], tor: [[0], [.10, -.02, 0, 0, .02], [.20, .30, .04, 0, .24], [.32, .02, 0, 0, .06], [.42, .28, -.05, 0, .24], [.60, -.10, 0, 0, -.10], [.80, .10, .02, 0, .14], [1]], look: [[0], [.20, .36, 0, 0], [.32, .0, .04, .06], [.42, .36, -.04, 0], [.62, -.50, .04, .06], [.80, .10, -.10, -.06], [1]], face: [[0], [.18, .30, 0, 1, .4, .9], [.30, .10, .1, 1, .2, .8], [.42, .40, 0, 1, .6, 1], [.62, .90, .8, .2, .3, .2], [.80, .12, .5, .2, .1, .2], [1]],
      L: [[0, 'hang'], [.11, 'out', 'fist', [-.16, -.06, .02]], [.20, 'pocket', 'fist', [.004, -.03, .02]], [.31, 'out', 'fist', [-.16, -.06, .02]], [.42, 'pocket', 'fist', [.004, -.03, .02]], [.62, 'out', 'spread', [-.04, .06, .04]], [.86, 'hang'], [1, 'hang']], R: [[0, 'hang'], [.11, 'out', 'fist', [-.16, -.06, .02]], [.20, 'pocket', 'fist', [.004, -.03, .02]], [.31, 'out', 'fist', [-.16, -.04, .02]], [.42, 'pocket', 'fist', [.004, -.03, .02]], [.62, 'out', 'spread', [-.04, .08, .04]], [.86, 'hang'], [1, 'hang']], mod: (ph, S) => { const k = hill(ph, .60, .66, .76, .84), s = Math.sin(TAU * 26 * ph); S.L[1] += .018 * k * s; S.R[1] -= .018 * k * s; } }),
    giveUp2: a({ as: 'giveUp', dur: 2.0, fps: 20, once: true, blink: [.40], // one look at the time he does not have, and the subject has changed
      look: [[0], [.16, .34, .36, .10], [.36, .38, .38, .08], [.50, -.02, -.40, -.06], [.72, .02, -.44, -.02], [1]], tor: [[0], [.18, .14, .10, .02, .17], [.40, .14, .10, .02, .18], [.56, .10, -.16, -.02, .13], [1]], L: [[0, 'hang'], [.18, 'slate', 'loose', [.03, .02, .02]], [.36, 'slate', 'loose', [.03, .02, .02]], [.60, 'hang'], [1, 'hang']], R: [[0, 'hang'], [.62, 'hang', 'spread', [.03, .03, .05]], [1, 'hang']], face: [[0], [.20, .05, .2, .4, .2, .5], [.52, ...WIDE], [1]], shrug: [[0], [.50, .044, .040], [.66, .010, .006], [1]] }),
    thanks2: a({ as: 'thanks', dur: 1.8, fps: 20, once: true, touch: 'r', blink: [.44], // two fingers to the brow and a grin that is there and gone
      R: [[0, 'hang'], [.24, 'cover', 'two', [.10, -.02, .03]], [.34, 'cover', 'two', [.085, -.03, .02]], [.46, 'out', 'two', [-.22, .34, .16]], [.62, 'tuck', 'loose', [.04, 0, 0]], [1, 'hang']], look: [[0], [.26, .10, 0, .10], [.36, .24, 0, .12], [.50, -.04, 0, -.06], [.76, .02, .06, -.08], [1]], tor: [[0], [.30, .16, .06, .02, .17], [.50, .05, 0, 0, .09], [1]], face: [[0], [.28, .06, .8, -.3, .1, .3], [.50, .14, 1, -.4, 0, .5], [.70, .08, .6, -.2, 0, .3], [1]] }),
    // fright
    flinch3: a({ as: 'flinch', dur: 1.2, once: true, calm: true, touch: true, blink: [.07, .40], // straight down, both arms over the head, and up again looking everywhere
      hip: [[0], [.14, 0, -.240, -.05, .12, 0, 0], [.34, 0, -.250, -.05, .13, 0, 0], [.66, -.01, -.070, -.01, .05, 0, 0], [1]], tor: [[0], [.13, .38, .04, .02, .30], [.34, .40, .04, .02, .32], [.62, .15, -.06, 0, .18], [1]], look: [[0], [.12, .55, .04, .04], [.34, .58, .02, .04], [.50, .04, -.50, -.04], [.66, .0, .46, .06], [.84, .02, 0, -.08], [1]], heel: [[0], [.14, .30, .26], [.36, .30, .26], [.66, 0, 0], [1]], shrug: [[0], [.12, .060, .060], [.40, .050, .050], [1]], face: [[0], [.10, .30, .3, .2, 1, 1], [.36, .20, .8, 0, .4, .4], [.50, ...WIDE], [.84, ...WIDE], [1]], L: [[0, 'hang'], [.13, 'cover', null, [.02, -.02, .02]], [.36, 'cover', null, [.02, -.02, .02]], [.62, 'tuck'], [1, 'hang']], R: [[0, 'hang'], [.14, 'cover', null, [.04, .02, .03]], [.36, 'cover', null, [.04, .02, .03]], [.64, 'tuck', null, [.02, .03, 0]], [1, 'hang']] }),
    jumpBack: a({ dur: 1.5, once: true, calm: true, blink: [.08], steps: [[0, .03, .15, .130, -.32, .24, .10], [1, .05, .19, -.140, -.26, -.24, .11], home(0, .54, .70, .05), home(1, .72, .90, .05)], hip: [[0], [.10, 0, .0, -.18, -.08, .10, .02], [.20, 0, -.140, -.28, .04, .06, .01], [.36, 0, -.090, -.26, .04, .02, 0], [.72, -.01, -.045, -.08, .05, 0, -.01], [1]], tor: [[0], [.09, -.10, .10, 0, -.04], [.21, .26, .12, 0, .22], [.44, .14, .04, 0, .16], [1]], look: [[0], [.08, .06, -.40, 0], [.36, .02, -.62, -.04], [.52, .0, .50, .06], [.72, .04, -.20, -.08], [1]], face: [[0], [.08, .60, 1, 0, 0, 0], [.40, ...WIDE], [.72, ...KEEN], [1]], shrug: [[0], [.10, .060, .060], [.40, .030, .030], [1]], L: [[0, 'hang'], [.11, 'out', null, [-.02, .20, .04]], [.34, 'out', 'claw', [-.10, .02, .06]], [.64, 'tuck'], [1, 'hang']], R: [[0, 'hang'], [.11, 'out', null, [-.02, .22, .04]], [.34, 'out', 'claw', [-.10, .04, .06]], [.66, 'tuck', null, [.02, .03, 0]], [1, 'hang']] }),
    handStop: a({ dur: 2.0, fps: 20, once: true, blink: [.60], // both palms at the bumper: whoa, whoa
      L: [[0, 'hang'], [.12, 'stop', 'flat', [.10, -.04, .02]], [.22, 'stop', null, [.08, .03, .10]], [.32, 'stop', null, [.09, -.02, .07]], [.42, 'stop', null, [.08, .03, .10]], [.66, 'tuck'], [1, 'hang']], R: [[0, 'hang'], [.14, 'stop', 'flat', [.10, -.02, .02]], [.25, 'stop', null, [.08, .05, .11]], [.35, 'stop', null, [.09, 0, .08]], [.45, 'stop', null, [.08, .05, .11]], [.66, 'tuck', null, [.02, .03, 0]], [1, 'hang']], hip: [[0], [.22, 0, -.060, -.05, .02, 0, 0], [.50, 0, -.055, -.05, .02, .02, 0], [1]], tor: [[0], [.20, .10, .02, 0, .13], [.50, .13, .06, .02, .15], [1]], look: [[0], [.18, .04, 0, -.04], [.44, .02, 0, .10], [.62, .06, .40, .06], [1]], face: [[0], [.16, .30, 1, 0, 0, 0], [.46, .24, .6, .5, 0, .2], [.72, ...KEEN], [1]] }),
    fall3: a({ as: 'fall', touch: true, dur: 1.9, once: true, ends: 'dead3', free: true, calm: true, blink: [], steps: [[0, .10, .24, .110, .24, .16, .08], [1, .24, .36, -.110, .16, -.20, .06], [0, .42, .72, ...TWIT_PRONE.feet[0], .03], [1, .46, .75, ...TWIT_PRONE.feet[1], .03]], // running on for two steps that nobody told to stop
      hip: [[0], [.08, -.01, -.04, .05, .10, -.10, -.02], [.24, 0, -.10, .18, .18, .06, .02], [.38, 0, -.28, .26, .18, 0, 0], [.52, 0, -.500, .32, .34, -.02, 0], [.64, 0, -.610, .40, .95, -.04, 0], [.75, .02, -.714, .44, 1.45, -.05, 0], [.80, .02, -.712, .44, 1.47, -.05, 0], [.88, ...TWIT_PRONE.hip], [1, ...TWIT_PRONE.hip]], tor: [[0], [.07, -.20, -.16, 0, -.10], [.24, .20, .08, -.03, .20], [.42, .24, -.04, .02, .26], [.60, .12, .02, 0, .10], [.75, -.06, .02, 0, -.08], [.86, ...TWIT_PRONE.tor], [1, ...TWIT_PRONE.tor]], look: [[0], [.07, -.24, 0, .04], [.24, .26, -.04, -.04], [.42, .34, .08, .04], [.58, .58, .40, .30], [.76, .56, 1.30, 1.20], [.88, ...TWIT_PRONE.look], [1, ...TWIT_PRONE.look]], face: [[0], [.07, .60, 1, 0, 0, 0], [.34, .35, .9, 0, .1, 0], [.60, .30, .4, 0, .6, .3], [.84, ...TWIT_PRONE.face], [1, ...TWIT_PRONE.face]],
      L: [[0, 'hang'], [.10, 'out', null, [0, .14, 0]], [.30, 'out', null, [-.06, .04, .10]], [.50, 'lieC', 'spread', [-.02, -.10, .12]], [.74, 'lieC', 'spread'], [.86, 'lieC'], [1, 'lieC']], R: [[0, 'hang'], [.10, 'out', null, [-.02, .06, -.06]], [.40, 'tuck', 'claw'], [.60, 'lieD', 'relax', [0, .10, .06]], [.78, 'lieD'], [1, 'lieD']], mod: FIN.toesBack(D, .44, .70) }),
    dead3: a({ as: 'dead', touch: true, dur: 4, still: true, free: true, calm: true, blink: [], feet: TWIT_PRONE.feet, hip: [[0, ...TWIT_PRONE.hip]], tor: [[0, ...TWIT_PRONE.tor]], look: [[0, ...TWIT_PRONE.look]], face: [[0, ...TWIT_PRONE.face]], L: [[0, 'lieC']], R: [[0, 'lieD']], mod: (ph, S) => { S.breath = 0; FIN.toesBack(D, -2, -1)(ph, S); } }),
    // small steps that keep him out of walls, cars and people
    sideL: a({ slide: .28, dur: .66, lift: .045, look: [[0, .04, .06, -.04], [.5, .04, .10, .02]], tor: [[0, .13, .03, .03, .14], [.5, .14, -.02, -.03, .15]], face: [[0, ...KEEN]], L: [[0, 'tuck', 'claw', [.05, .02, .02]]], R: [[0, 'tuck', 'claw', [.05, .04, .02]]] }),
    squeezeL: a({ slide: .24, dur: .80, lift: .040, touch: true, feet: [[.080, .010, .08], [-.085, -.012, -.10]], look: [[0, .06, .70, .04], [.5, .06, .60, .02]], tor: [[0, .02, .06, 0, .02], [.5, 0, .03, 0, .01]], face: [[0, .04, .7, 0, 0, .4]], shrug: [[0, .034, .034]], L: [[0, 'hugA', 'flat'], [.5, 'hugA', 'flat', [0, .006, 0]]], R: [[0, 'hugB', 'flat'], [.5, 'hugB', 'flat', [0, .006, 0]]] }),
    backStep: a({ G: { ...TG, dur: .84, stride: .78, off: .60, strike: .08, push: .50, lift: .060, lean: .05, curl: .13, arm: .14, gaze: .03, yaw: .06, limp: 0, nod: .012, track: .070, skew: 0 }, back: true, cycles: 3, look: [[0, .02, 0, .08], [.30, .02, .04, .12], [.40, .06, -.75, 0], [.50, .06, -.70, 0], [.60, .02, 0, -.10]], face: [[0, ...WIDE], [.45, ...KEEN]], L: [[0, 'tuck', null, [.03, .03, .02]]], R: [[0, 'tuck', null, [.04, .05, .02]]] }),
    turnL: a({ turn: .95, dur: .72, lift: .045, look: [[0, .06, .24, -.02], [.5, .05, .18, .02]], tor: [[0, .11, .09, .01, .13], [.5, .11, .05, -.01, .14]] }),
  });
  Object.assign(c, {
    circleR: mirror(c.circle), standR: flipped('stand'), idle2R: flipped('idle2'), scratchR: mirror(c.scratch), walkR: flipped('walk'), walkSqueezeR: mirror(c.walkSqueezeL), hurryR: flipped('hurry'), approachR: flipped('approach'), followR: mirror(c.follow), followR2: flipped('follow2', { as: 'followR' }), leaveR: flipped('leave'),
    begR: flipped('beg'), beg2R: flipped('beg2'), beg3R: flipped('beg3'), blockR: flipped('block'), rejectR: flipped('reject'), rageR: flipped('rage'), giveUpR: flipped('giveUp'), flinch2: flipped('flinch'), cower2: flipped('cower'), flee2: flipped('flee'), fall2: flipped('fall', { ends: 'dead2' }), dead2: flipped('dead'), dartR: mirror(c.dart), hopAsideR: mirror(c.hopAside), sniffR: mirror(c.sniff),
    sideR: mirror(c.sideL, { slide: -c.sideL.slide }), squeezeR: mirror(c.squeezeL, { slide: -c.squeezeL.slide }), turnR: mirror(c.turnL, { turn: -c.turnL.turn }), glanceBackR: mirror(c.glanceBack), wallHandR: mirror(c.wallHand, { side: 'r' }), jumpBackR: mirror(c.jumpBack),
  });
  return c;
}

// ───────────────────────── the cast ─────────────────────────
const cast = (D, K, looks, neckRows, clips) => looks.map((L) => ({ bones: D.bones, build: build(D, K, L, neckRows), stride: clips.walk.stride, clips, cap: 4, pack: !!L.pack }));
export const STRAYS_A = { looming: cast(LOOM, LK, LOOM_LOOKS, NECK_L, loomClips(LOOM)), twitch: cast(TWIT, TK, TWIT_LOOKS, NECK_T, twitClips(TWIT)) };

/** What each character can do beyond the common clips. reach = metres from their feet to the furthest fingertip, toe or face; 0 = keeps to himself. */
const sign = (person, list) => list.map(([clip, role, reach]) => ({ clip, role, once: !!person.clips[clip].once, dur: person.clips[clip].dur, reach }));
export const SIGNATURE = {
  looming: sign(STRAYS_A.looming[0], [
    ['stare', 'idle', 0], ['chestStop', 'pester', .50], ['slapUp', 'startle', .82], ['leanIn', 'pester', .65], ['loomOver', 'pester', .65], ['punchPalm', 'pester', 0], ['kickBin', 'startle', .80], ['lunge', 'startle', .80],
    ['idle4', 'idle', 0], ['idle5', 'idle', 0], ['yawn', 'idle', 0], ['cold', 'idle', 0], ['glanceBack', 'idle', 0], ['glanceBackR', 'idle', 0], ['argue', 'pester', .75],
    ['wipe', 'idle', 0], ['backwards', 'pester', .80], ['beckon', 'pester', .80], ['rubFingers', 'pester', .75], ['barge', 'startle', .55], ['snatch', 'startle', .90], ['knuckles', 'idle', 0],
  ]),
  twitch: sign(STRAYS_A.twitch[0], [
    ['circle', 'pester', .35], ['circleR', 'pester', .35], ['scratch', 'idle', 0], ['freeze', 'startle', 0], ['dart', 'startle', .82], ['mutter', 'idle', 0], ['count', 'idle', 0], ['hoodPull', 'exit', 0],
    ['behindYou', 'pester', .80], ['rock', 'idle', 0], ['dropGrab', 'startle', .55], ['hopAside', 'startle', .25], ['sniff', 'pester', .55],
    ['idle4', 'idle', 0], ['idle5', 'idle', 0], ['sneeze', 'idle', 0], ['glanceBack', 'idle', 0], ['glanceBackR', 'idle', 0], ['scratchR', 'idle', 0], ['argue', 'pester', .55], ['dartR', 'startle', .82], ['hopAsideR', 'startle', .25], ['sniffR', 'pester', .55],
  ]),
};
