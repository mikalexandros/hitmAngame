// THE GAME ITSELF: puts the finished parts in order and hands every one of them its turn, frame by frame.
//
//   menu --> (wait for the party) --> brief --> hunt <--> held (cell, coffin, van)
//                                       ^        |  \--> down --> helped up again, or the round is lost
//                                       |        v
//                                       +--- result: the target is hit, or nobody is left     (out = lost in the coffin, watching the others)
//
// No host has to exist: everybody carries [seed, round] in every message, the highest round wins, and of two with the same number the one of
// whoever is here longest. Whoever is here longest also starts the next round; the others do it a little later if that does not happen.
// Two worlds: `ctx.scene` is the street (one group that can be hidden at once), `inner.scene` holds the rooms and stands beside it.
import * as THREE from 'three';
import { PAL, U, paint } from '../style.js';
import { Builder, mix } from '../kit.js';
import { BUILDINGS, TKTS, groundY, isRoad } from '../layout.js';
import { PEOPLE } from '../people.js';
import { buildWalkers } from '../paths.js';
import { ITEMS } from '../items.js';
import { TRASH } from '../city/trash.js';
import { FURNITURE } from '../city/props.js';
import { hideoutOf } from '../city/hideout.js';
import { Happenings, boneMatrix } from './happenings.js';
import { Brain, pickTarget } from './brain.js';
import { playBriefing } from './briefing.js';
import { buildBunker } from './bunker.js';
import { renderInto } from './room.js';
import { lost } from './pause.js';
import { Drive } from '../drive.js';
import { Hand, Spring, buildVanExterior, pistol, startCaptivity, warmCaptivity, wrap } from './captive.js';

const PI = Math.PI, TAU = PI * 2, V3 = THREE.Vector3;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), lerp = (a, b, k) => a + (b - a) * k;
const smooth = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };
const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a)), r2 = (v) => Math.round(v * 100) / 100;
const clock = () => performance.now() / 1000 - lost.here; // for things only this screen cares about
const MAG = 7, HELP = 2.6, REACH = 1.8, SHOW = 6.5;
const touch = matchMedia('(pointer: coarse)').matches;

// ───────────────────────── words and marks on the glass ─────────────────────────
const $ = (id) => document.getElementById(id);
/** Style is only written when it really changes. */
const see = (el, v) => { const q = Math.round(clamp(v) * 50) / 50; if (el.shown !== q) { el.shown = q; el.style.opacity = String(q); } };
const say = (el, s) => { if (el.said !== s) { el.said = s; el.textContent = s; } };
const mark = (el, name, on) => { const k = '_' + name; if (el[k] !== on) { el[k] = on; el.classList.toggle(name, on); } };

// ───────────────────────── your own hands ─────────────────────────
/** The street's paint for something right before your eyes: it is squeezed into the front tenth of the depth, so no wall ever cuts it. */
function near(m) {
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    base(s, r);
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.z = gl_Position.z*.1 - gl_Position.w*.9;').replace('vPp = vWp; vPn = vWn; vStill = 1.;', 'vPp = position*3.; vPn = normal; vStill = 0.;');
  };
  m.customProgramCacheKey = () => 'paintNear'; return m;
}
class Arms {
  constructor(scene) {
    const m = near(paint()), g = this.group = new THREE.Group(); g.name = 'hands'; g.visible = false; g.userData.off = true; scene.add(g);
    const p = this.gun = pistol(m), G = p.group; G.rotation.order = 'YXZ'; g.add(G);
    this.right = new Hand(m, 1, ['trigger', 'grip'], 'glove'); wrap(this.right, -.052); G.add(this.right.mesh);
    // The other hand closes over the first and comes in from the side.
    this.left = new THREE.Group(); const l = this.other = new Hand(m, -1, ['grip', 'relax'], 'glove'); wrap(l, 0); l.mesh.scale.setScalar(1.14); this.left.add(l.mesh); G.add(this.left);
    const b = new Builder(); b.paint(PAL.soot, { gloss: .4, k: 1.2 }).box({ w: .021, h: .092, d: .036, y: -.05, z: -.012, ch: .003 }); b.paint(PAL.ink, { gloss: .2 }).box({ w: .026, h: .010, d: .044, y: -.058, z: -.012, ch: .003 }); b.paint(PAL.ochre, { gloss: .6 }).box({ w: .010, h: .010, d: .026, y: .040, z: -.012, ch: .004 });
    this.mag = new THREE.Mesh(b.geometry(), m); this.mag.position.set(.0, .02, .0); this.mag.visible = false; this.left.add(this.mag);
    G.traverse((o) => { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; });
    this.k = 0; this.run = 0; this.flash = 0; this.load = 0; this.squeeze = 0; this.kick = new Spring(260, 17); this.roll = new Spring(120, 11); this.sx = new Spring(90, 14); this.sy = new Spring(90, 14); this.tip = new V3();
  }
  get ready() { return this.k > .85 && this.load <= 0; }
  fire() { this.flash = 1; this.squeeze = 1; this.kick.v += 9; this.roll.v += (Math.random() - .5) * 5; this.gun.fire.rotation.z = Math.random() * TAU; }
  reload() { this.load = 1.5; }
  hide() { this.k = 0; this.load = 0; this.flash = 0; this.group.visible = false; }
  update(dt, camera, on, speed, bob, dyaw, dpitch, empty) {
    this.k = clamp(this.k + (on ? dt / .42 : -dt / .34)); const k = this.k; this.group.visible = k > .01; if (k <= .01) { this.load = 0; return; }
    const e = smooth(k), G = this.gun.group, L = this.load; if (L > 0) this.load = Math.max(0, L - dt);
    this.run += ((speed > 3.4 ? 1 : 0) - this.run) * (1 - Math.exp(-dt * 7)); this.flash = Math.max(0, this.flash - dt * 13); this.squeeze = Math.max(0, this.squeeze - dt * 5);
    this.sx.to = clamp(dyaw / Math.max(dt, .004) * .010, -.05, .05); this.sy.to = clamp(dpitch / Math.max(dt, .004) * .008, -.035, .035);
    const kick = this.kick.step(dt), roll = this.roll.step(dt), sx = this.sx.step(dt), sy = this.sy.step(dt), t = clock(), w = Math.min(1, speed / 2), r = this.run;
    const u = 1 - L / 1.5, dip = L > 0 ? smooth(u / .22) * (1 - smooth((u - .80) / .20)) : 0, away = L > 0 ? smooth((u - .10) / .22) * (1 - smooth((u - .50) / .26)) : 0; // reload: tilt, fetch, push home, up again
    G.position.set(lerp(.17, .058, e) + Math.cos(bob * .5) * .006 * w + r * .035 + sx, lerp(-.46, -.128, e) + Math.sin(bob) * .005 * w - r * .05 + Math.sin(t * 1.3) * .0014 - dip * .015 - sy, lerp(-.26, -.40, e) + kick * .050 + r * .05);
    G.rotation.set(lerp(1.15, -.012, e) + r * .50 - kick * .50 - dip * .34 + sy * 1.4 + Math.sin(t * 1.3 + 1) * .003, PI + .02 + sx * 1.6 + r * .22, roll * .15 + dip * .42 - r * .10);
    this.left.position.set(.004 + away * .10, -.060 - away * .34, -.002 - away * .10); this.left.rotation.set(0, -.62 - away * .3, 0); this.mag.visible = L > 0 && u > .28 && u < .74;
    this.right.pose('trigger', 'grip', this.squeeze * .5); this.other.pose('grip', 'relax', away * .6);
    this.gun.slide.position.z = empty && L <= 0 || L > 0 && u < .8 && this.locked ? -.024 : -.026 * clamp(this.flash * 1.4); this.gun.fire.visible = this.flash > .3; this.gun.fire.scale.setScalar(.7 + this.flash * .5);
    this.group.position.copy(camera.position); this.group.quaternion.copy(camera.quaternion);
  }
  /** World place of the muzzle, as the eye sees it. */
  muzzle() { this.group.updateMatrixWorld(true); return this.gun.fire.getWorldPosition(this.tip); }
}

// ───────────────────────── small things in the street ─────────────────────────
class Pile {
  constructor(world, geo, mat, cap, shadow = true) { const m = this.m = new THREE.InstancedMesh(geo, mat, cap); this.cap = cap; this.n = 0; m.frustumCulled = false; m.count = 0; m.visible = false; m.castShadow = shadow; m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); world.add(m); }
  put(M) { if (this.n < this.cap) M.toArray(this.m.instanceMatrix.array, this.n++ * 16); }
  end() { const m = this.m; m.count = this.n; m.visible = this.n > 0; if (this.n) m.instanceMatrix.needsUpdate = true; this.n = 0; }
}
const _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _a = new V3(), _b = new V3(), _s = new V3(), FWD = new V3(0, 0, 1);
/** Things that fly, fall, bounce once and disappear: casings, chips, dust. */
class Bits {
  constructor(world, geo, mat, cap) { this.pile = new Pile(world, geo, mat, cap, false); this.L = Array.from({ length: cap }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, a: 0, b: 0, s: 1, drag: 0, g: 9.8 })); this.i = 0; }
  add(x, y, z, vx, vy, vz, life, s = 1, g = 9.8, drag = 0) { const o = this.L[this.i = (this.i + 1) % this.L.length]; o.life = o.max = life; o.x = x; o.y = y; o.z = z; o.vx = vx; o.vy = vy; o.vz = vz; o.s = s; o.g = g; o.drag = drag; o.a = Math.random() * TAU; o.b = Math.random() * TAU; }
  step(dt) {
    for (const o of this.L) {
      if (o.life <= 0) continue; o.life -= dt; const k = Math.exp(-o.drag * dt); o.vx *= k; o.vz *= k; o.vy = o.vy * k - o.g * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
      const g = groundY(o.x, o.z) + .012; if (o.y < g) { o.y = g; o.vy = o.vy < -.6 ? -o.vy * .32 : 0; o.vx *= .55; o.vz *= .55; } else { o.a += dt * 14; o.b += dt * 9; }
      _m.compose(_a.set(o.x, o.y, o.z), _q.setFromEuler(_e.set(o.a, o.b, 0)), _s.setScalar(Math.max(.001, o.s * Math.min(1, o.life / (o.max * .35))))); this.pile.put(_m);
    }
    this.pile.end();
  }
}
const inHand = { ...Object.fromEntries(Object.entries(ITEMS).map(([k, I]) => [k, I.at])), pistol: new THREE.Matrix4().makeRotationX(PI / 2).setPosition(.022, -.095, .035), phone: new THREE.Matrix4().makeTranslation(.026, -.10, .006), bag: new THREE.Matrix4().makeTranslation(.018, -.095, .01) };
class Street {
  constructor(ctx) {
    const W = ctx.scene, M = ctx.paintMat, make = (fill) => { const b = new Builder(); fill(b); return b.geometry(); };
    const gun = make((b) => { b.paint(PAL.soot, { gloss: .45, k: 1.2 }).box({ w: .026, h: .031, d: .172, y: 0, z: .049, ch: .004 }); b.paint(PAL.ink, { gloss: .2, k: 1.4 }).box({ w: .022, h: .015, d: .145, y: -.015, z: .040, ch: .002 }); b.at({ y: -.108, z: -.034, rx: .16 }, () => b.box({ w: .028, h: .100, d: .048, ch: .006 })); b.tube([[0, -.012, .066], [0, -.036, .064], [0, -.038, .036], [0, -.026, .018]], .003, 5); });
    const phone = make((b) => { b.paint(PAL.ink, { gloss: .5 }).box({ w: .009, h: .150, d: .072, y: -.075, ch: .003 }); b.paint(mix(PAL.glassBlue, PAL.white, .5), { glow: .7 }).quad([.0052, -.066, -.030], [.0052, .066, -.030], [.0052, .066, .030], [.0052, -.066, .030], [1, 0, 0]); });
    const bag = make((b) => { b.paint(PAL.umber, { gloss: .1, k: .8 }).loft([[-.27, .060, .10], [-.25, .110, .125], [-.10, .125, .138], [.10, .125, .138], [.25, .110, .125], [.27, .060, .10]].map(([z, w, h]) => Array.from({ length: 14 }, (_, i) => { const a = i / 14 * TAU; return [Math.cos(a) * w, -.32 + Math.sin(a) * h, z]; }))); b.paint(PAL.ink, { gloss: .2 }).box({ w: .012, h: .008, d: .44, y: -.186, ch: .002 }); b.paint(PAL.camel, { gloss: .15, k: .8 }); for (const x of [-1, 1]) b.tube([[x * .108, -.26, -.13], [x * .075, -.13, -.09], [x * .012, -.012, -.05], [x * .012, -.004, 0], [x * .012, -.012, .05], [x * .075, -.13, .09], [x * .108, -.26, .13]], .010, 6); });
    const star = make((b) => { b.paint(mix(PAL.lamp, PAL.white, .7), { glow: 3 }); for (const [w, h] of [[1, .055], [.055, .6], [.16, .16]]) { b.face([[-w, 0, 0], [0, -h, 0], [w, 0, 0], [0, h, 0]], [0, 0, 1]); } });
    const flame = make((b) => { b.paint(mix(PAL.lamp, PAL.white, .5), { glow: 2.6 }).ball({ r: .06, z: .05, sz: 1.5, seg: 8, rows: 5 }); b.paint(mix(PAL.lamp, PAL.ochre, .5), { glow: 1.8 }); for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + .4; b.tube([[Math.cos(a) * .02, Math.sin(a) * .02, .02], [Math.cos(a) * .10, Math.sin(a) * .10, .12]], (t) => .022 * (1 - t) + .001, 5); } });
    const line = make((b) => b.paint(mix(PAL.lamp, PAL.white, .4), { glow: 1.4 }).box({ w: .012, h: .012, d: 1, y: -.006, z: .5 }));
    const shell = make((b) => b.paint(PAL.ochre, { gloss: .6 }).at({ y: -.009 }, () => b.lathe([[.0040, 0], [.0048, .001], [.0046, .018], [.0036, .0185]], 7))), clod = make((b) => b.paint(mix(PAL.concrete, PAL.umber, .35)).ball({ r: 1, seg: 7, rows: 5 }));
    this.items = { pistol: new Pile(W, gun, M, 28), phone: new Pile(W, phone, M, 48), bag: new Pile(W, bag, M, 8) }; for (const [k, I] of Object.entries(ITEMS)) this.items[k] = new Pile(W, make(I.make), M, I.cap); this.star = new Pile(W, star, M, 6, false); this.flame = new Pile(W, flame, M, 6, false); this.line = new Pile(W, line, M, 6, false);
    this.shells = new Bits(W, shell, M, 12); this.dust = new Bits(W, clod, M, low(ctx) ? 40 : 90);
    this.shots = Array.from({ length: 6 }, () => ({ t: 0, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, own: false })); this.si = 0;
    // Threat cars borrow their bodies from the cars that already stand in the street.
    const g = W.children.filter((m) => m.name === 'traffic' && m.isInstancedMesh); this.cars = {}; if (g.length >= 4) { this.cars.taxi = new Pile(W, g[0].geometry, M, 3); this.cars.sedan = new Pile(W, g[2].geometry, M, 3); }
    this.van = buildVanExterior(ctx); this.parked = [0, 1].map(() => ({ v: buildVanExterior(ctx), id: null, end: 0 }));
    const side = (fill) => { const m = new THREE.Mesh(make(fill), M); m.castShadow = true; m.receiveShadow = true; this.van.group.add(m); return m; };
    this.hold = side((b) => { b.paint(PAL.ink, { k: .4 }); for (const x of [-1, 1]) b.quad([x * 1.002, .46, -1.0], [x * 1.002, .46, 0], [x * .955, 1.98, 0], [x * .955, 1.98, -1.0], [x, .05, 0]); });
    this.door = side((b) => { b.paint(mix(PAL.ink, PAL.navy, .32), { gloss: .3, k: 1.25 }); for (const x of [-1, 1]) b.quad([x * 1.035, .44, -.62], [x * 1.035, .44, .62], [x * .990, 2.02, .62], [x * .990, 2.02, -.62], [x, .05, 0]); });
    this.o = { x: 0, y: 0, z: 0, yaw: 0, clip: 'stand', phase: 0, clip2: null, phase2: 0, mix: 0, hide: false, s: 1, lean: 0 }; this.can = new WeakMap(); this.list = [];
  }
  /** A gun went off somewhere: a tongue of fire and the bullet's line, for a blink. */
  shot(x, y, z, tx, ty, tz, own = false) { const s = this.shots[this.si = (this.si + 1) % this.shots.length]; s.t = own ? .05 : .085; s.x = x; s.y = y; s.z = z; s.tx = tx; s.ty = ty; s.tz = tz; s.own = own; }
  chips(x, y, z, n = 5) { for (let i = 0; i < n; i++) this.dust.add(x, y, z, (Math.random() - .5) * 1.4, Math.random() * 1.6, (Math.random() - .5) * 1.4, .35 + Math.random() * .3, .008 + Math.random() * .016); }
  blast(x, z, r) { const y = groundY(x, z) + .3; for (let i = 0; i < 60; i++) { const a = Math.random() * TAU, v = r * (.5 + Math.random()); this.dust.add(x, y, z, Math.cos(a) * v, 1.5 + Math.random() * 5, Math.sin(a) * v, .9 + Math.random() * 1.3, .05 + Math.random() * .24, 5, 1.6); } this.shot(x, y, z, x, y + .5, z); }
  clear() { for (const p of this.parked) { p.v.show(false); p.id = null; p.end = 0; } this.van.show(false); for (const s of this.shots) s.t = 0; for (const b of [this.shells, this.dust]) for (const o of b.L) o.life = 0; }
  carries(w) { const B = PEOPLE[w.person]?.bones; if (!B) return false; let k = this.can.get(B); if (k === undefined) { k = ['rHand', 'lHand', 'head', 'chest', 'root'].every((n) => B.some((b) => b.name === n)); this.can.set(B, k); } return k; }
  /** What somebody has in the right hand. */
  item(w, kind, t, cam) {
    if (!kind || !inHand[kind] || w.x === undefined || Math.hypot(w.x - cam.x, w.z - cam.z) > 60 || !this.carries(w)) return; if (this.crowd) { if (this.crowd.bone(w, 'rHand', _m)) { _m.multiply(inHand[kind]); this.items[kind].put(_m); } return; } const o = this.o, K = PEOPLE[w.person]; o.y = .15; o.mix = 0; o.clip2 = null; o.phase2 = 0; o.hide = false; o.s = 1; o.lean = 0; w.at(t, o, cam); if (w.over) w.over(t, o);
    if (o.hide || !K.clips[o.clip] || (o.clip2 && !K.clips[o.clip2])) return; boneMatrix(K, o, 0, _m); _m.multiply(inHand[kind]); this.items[kind].put(_m);
  }
  /** cars: what brain.vehicles() pushed. */
  drive(cars, t, dt, camera) {
    let van = null; for (const p of this.parked) p.seen = false;
    for (const c of cars) {
      if (c.held) { let p = this.parked.find((q) => q.id === c.held && !q.end); if (!p) { p = this.parked.find((q) => q.id === null); if (!p) continue; p.id = c.held; p.end = 0; p.v.place(c.x, c.z, c.yaw); p.v.show(true); } p.seen = true; }
      else if (c.kind === 'van') { if (!van) van = c; }
      else if (this.cars[c.kind]) { _m.makeRotationY(c.yaw).setPosition(c.x, 0, c.z); this.cars[c.kind].put(_m); }
    }
    const now = clock(), C = camera.position;
    for (const p of this.parked) if (p.id !== null) { if (!p.seen && !p.end) { p.v.burst(); p.end = now + 8; } if (p.end && now > p.end && (now > p.end + 25 || Math.hypot(p.v.x - C.x, p.v.z - C.z) > 20)) { p.v.show(false); p.id = null; p.end = 0; } p.v.update(t, dt); }
    const v = this.van; if (van) { v.place(van.x, van.z, van.yaw); if (!v.visible) v.show(true); const d = smooth(van.door); this.hold.visible = this.door.visible = d > .02; this.hold.scale.z = 1.24 * Math.max(.02, d); this.hold.position.z = .23; this.door.position.z = lerp(-.39, -1.62, d); } else if (v.visible) v.show(false);
  }
  things(list, camera) {
    for (const g of list) {
      if (g.kind === 'bag') { _m.makeTranslation(g.x, g.y + .46, g.z); this.items.bag.put(_m); }
      else if (g.kind === 'glint' && g.k > .02) { const d = camera.position.distanceTo(_a.set(g.x, g.y, g.z)); _m.compose(_a, camera.quaternion, _s.setScalar(g.k * (.12 + d * .011))); this.star.put(_m); }
    }
  }
  end(dt) {
    for (const s of this.shots) if (s.t > 0) {
      s.t -= dt; _a.set(s.x, s.y, s.z); _b.set(s.tx - s.x, s.ty - s.y, s.tz - s.z); const l = _b.length() || 1; _q.setFromUnitVectors(FWD, _b.divideScalar(l)); if (!s.own) { _m.compose(_a, _q, _s.setScalar(1)); this.flame.put(_m); }
      _m.compose(_a.addScaledVector(_b, l * .12), _q, _s.set(1, 1, l * .8)); this.line.put(_m);
    }
    this.shells.step(dt); this.dust.step(dt); for (const k in this.items) this.items[k].end(); for (const k in this.cars) this.cars[k].end(); this.star.end(); this.flame.end(); this.line.end();
  }
}
const low = (ctx) => !!ctx.low;

// ───────────────────────── the others ─────────────────────────
const GAITS = ['walk', 'walkEasy', 'walkBrisk', 'walkProud', 'walkLight', 'walkPockets'];
class Friend {
  constructor(id, m) {
    this.id = id; this.friend = true; this.person = 'man'; let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 9973; this.gait = PEOPLE.man.clips[GAITS[h % GAITS.length]] ? GAITS[h % GAITS.length] : 'walk';
    const p = m.p; this.p = p; this.g = null; this.px = p[0]; this.py = p[1]; this.pz = p[2]; this.yaw = p[3]; this.ph = 0; this.pr = 0; this.w = 1; this.a = 0; this.run = 0; this.heard = -1; this.shotAt = -9; this.downAt = 0; this.since = this.fresh = clock(); this.beat = -1; this.s = 'b'; this.look = 'b';
    this.info = { id, x: p[0], y: p[1], z: p[2], yaw: p[3], speed: 0, state: 'down', drawn: false }; this.take(m);
  }
  take(m) { this.p = m.p; if (m.g) { if (m.g.k !== this.beat) { this.beat = m.g.k; this.fresh = clock(); } if (m.g.s !== this.s) { if (m.g.s === 'd') this.downAt = clock(); this.s = m.g.s; this.since = clock(); if (this.s === 'w' || this.s === 'l') { if (this.look === 'b') this.look = 'h'; } else this.look = this.s; } this.g = m.g; } }
  step(dt) {
    const p = this.p, far = Math.hypot(p[0] - this.px, p[2] - this.pz) > 8, k = far ? 1 : 1 - Math.exp(-dt * 11), ox = this.px, oz = this.pz; this.px += (p[0] - this.px) * k; this.py += (p[1] - this.py) * k; this.pz += (p[2] - this.pz) * k; this.yaw += turn(this.yaw, p[3]) * k;
    const d = far ? 0 : Math.hypot(this.px - ox, this.pz - oz), C = PEOPLE[this.person].clips; this.ph += d / (C[this.gait].stride || 1.4); this.pr += d / (C.run.stride || 2.4); const e = 1 - Math.exp(-dt * 8); this.w += ((p[4] > .3 ? 0 : 1) - this.w) * e; this.run += ((p[4] > 3.3 ? 1 : 0) - this.run) * e; this.a += ((this.g?.d ? 1 : 0) - this.a) * (1 - Math.exp(-dt * 6));
    const i = this.info; i.x = this.px; i.y = this.py; i.z = this.pz; i.yaw = this.yaw; i.speed = p[4]; i.drawn = !!this.g?.d; i.state = this.s === 'h' ? 'hunt' : this.s === 'c' ? 'held' : 'down';
  }
  at(t, o) {
    if (this.look !== 'h' && this.look !== 'd' || this.car) { o.hide = true; return; } const C = PEOPLE[this.person].clips, now = clock(); o.x = this.px; o.y = this.py; o.z = this.pz; o.yaw = this.yaw + PI; o.clip2 = null; o.phase2 = 0; o.mix = 0;
    if (this.look === 'd') { const u = (now - this.downAt) / C.fall.dur; if (u < 1) { o.clip = 'fall'; o.phase = u; } else { o.clip = 'dead'; o.phase = t / C.dead.dur; } return; }
    const a = this.a, w = this.w, u = (now - this.shotAt) / C.fire.dur; if (u < 1 && w > .8 && a > .5) { o.clip = 'fire'; o.phase = u; return; }
    if (a < .01 && w < .02) { o.clip = this.gait; o.phase = this.ph; if (this.run > .01) { o.clip2 = 'run'; o.phase2 = this.pr; o.mix = this.run; } return; }
    if (w > .985) { o.clip = 'aim'; o.phase = t / C.aim.dur; if (a < .99) { o.clip2 = 'stand'; o.phase2 = t / C.stand.dur; o.mix = 1 - a; } return; }
    const fast = this.run > .5; o.clip = fast ? 'run' : this.gait; o.phase = fast ? this.pr : this.ph; if (a < .01) { o.clip2 = 'stand'; o.phase2 = t / C.stand.dur; o.mix = w; } else { o.clip2 = 'aim'; o.phase2 = t / C.aim.dur; o.mix = Math.max(w, .45 * a); }
  }
}

// ───────────────────────── the game ─────────────────────────
export class Play {
  /** strays, visitors: the modules, or null when they could not be loaded. fit(): sets the camera's lens back to the street's. */
  constructor({ renderer, scene, world, camera, sun, post, ctx, ticks, walkers, crowd, player, strays, visitors, fit }) {
    Object.assign(this, { renderer, scene, world, camera, sun, post, ctx, ticks, walkers, crowd, player, fit }); this.kits = { strays, visitors }; this.inner = { ...ctx, scene };
    this.mode = 'menu'; this.off = new Set(); this.id = 'me'; this.party = null; this.ids = []; this.friends = new Map(); this.mates = new Map(); this.R = null; this.next = null; this.over = null; this.waitFrom = 0;
    this.brain = this.happenings = this.strays = this.visitors = this.film = this.c = this.arms = this.street = null; this.brainFails = 0; this.filmDone = false; this.kind = 'man'; this.vague = 0;
    this.me = { id: 'me', x: 0, y: 0, z: 0, yaw: 0, speed: 0, state: 'down', drawn: false, ammo: MAG, wriggle: 0, busy: false }; this.n = 0; this.events = []; this.sentAt = 0; this.sent = ''; this.msg = { p: [0, 0, 0, 0, 0], g: { r: [1, 0], s: 'b', d: 0, k: 0, e: [], w: [], c: null } }; this.lastFrame = 0;
    this.mag = MAG; this.drawn = false; this.trigger = false; this.pressed = false; this.lastShot = 0; this.picture = false; this.hasPicture = false; this.stage = 'calm';
    this.veil = 0; this.dark = 0; this.pain = 0; this.jolt = 0; this.fall = 0; this.help = 0; this.downAt = 0; this.heldAt = 0; this.grab = null; this.note = { s: '', until: 0 }; this.back = [player.x, player.z];
    this.cue = { x: 0, z: 0, level: 0, until: 0 }; this.cueK = 0; this.pull = { x: 0, z: 0, until: 0 }; this.fx = null; this.all = []; this.folk = []; this.cars = []; this.stuff = []; this.input = { yaw: 0, pitch: 0, press: false, hold: false, move: [0, 0] }; this.w = { r: 0, f: 0, run: false };
    const seen = { x: 0, z: 0, yaw: 0, kind: '' }; this.quarry = () => { const q = this.brain?.target; if (!q || q.dead || !Number.isFinite(q.px + q.pz + q.pyaw)) return null; seen.x = q.px; seen.z = q.pz; seen.yaw = q.pyaw; seen.kind = q.person; this.crowd?.shift(q, seen); return seen; }; // whom the screens in the van follow
    this.ray = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 }; this.dir = new V3(); this.eye = new V3(); this.first = true;
    this.push = (w) => { this.all.push(w); }; this.pushFolk = (w) => { this.folk.push(w); this.all.push(w); }; this.pushCar = (c) => { if (c.held !== this.id) this.cars.push(c); }; this.pushThing = (g) => { this.stuff.push(g); };
    this.el = {}; for (const id of ['edge', 'left', 'right', 'hurt', 'veil', 'dot', 'life', 'lifeBar', 'ammo', 'hint', 'word', 'pic', 'padGun', 'padFire', 'padPic', 'padPress', 'padCar', 'padHorn', 'padView', 'party']) this.el[id] = $(id);
    player.act = (name, down) => this.act(name, down); if (touch) document.body.classList.add('touch');
    for (const [id, name] of [['padGun', 'draw'], ['padFire', 'fire'], ['padPic', 'picture'], ['padPress', 'press'], ['padCar', 'car'], ['padHorn', 'fire'], ['padView', 'view']]) {
      const b = this.el[id], up = () => player.press(name, false); b.addEventListener('pointerdown', (e) => { e.preventDefault(); player.press(name, true); }); for (const k of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(k, up);
    }
    this.wheel = new Drive({ ctx, camera, player, crowd }); addEventListener('resize', () => { if (this.wheel.on) this.wheel.relens(); });
    addEventListener('pagehide', () => { try { this.party?.leave(); } catch { /* the page is going anyway */ } });
  }

  /** A part broke: say so once, leave it out from now on, and keep the street open. */
  fail(name, e) {
    if (this.off.has(name)) return; this.off.add(name); console.error(`Switched off: ${name}.`, e);
    try {
      if (name === 'happenings') { const H = this.happenings; this.happenings = null; if (this.brain) this.brain.happenings = null; if (H) for (const n of H.notice.values()) if (n.w.over === n.fn) n.w.over = null; }
      else if (name === 'brain') { const B = this.brain; this.brain = null; this.off.delete(name); this.brainFails++; try { B?.dispose(); } catch { for (const w of this.walkers) w.over = null; } this.grab = null; if (this.mode === 'held') this.release(); if (this.brainFails < 3) this.finish(false); }
      else if (name === 'strays') { const S = this.strays; this.strays = null; this.fx = null; S?.dispose(); }
      else if (name === 'visitors') this.visitors = null;
      else if (name === 'street') this.street = null;
      else if (name === 'arms') { if (this.arms) this.arms.group.visible = false; this.arms = null; }
    } catch (x) { console.error(x); }
  }

  /** The heavy work, piece by piece, behind the loading bar. */
  async load(step) {
    this.everyone = this.ctx.low ? buildWalkers({ low: false }) : this.walkers; // a small computer draws fewer people, but scenes and strays must keep the same places as on the others
    const { ctx, inner } = this, rest = () => new Promise((r) => setTimeout(r, 0)); let i = 0; const jobs = [
      ['happenings', () => { this.happenings = new Happenings({ ctx, seed: 1, walkers: this.walkers, everyone: this.everyone }); }],
      ['street', () => { this.street = new Street(ctx); this.street.crowd = this.crowd; }],
      ['arms', () => { this.arms = new Arms(this.scene); }],
      ['bunker', () => { inner.bunker = buildBunker(inner); void inner.bunker.displays.photos.R.studio; }],
      ['cell', () => warmCaptivity(inner, 'cell')], ['coffin', () => warmCaptivity(inner, 'coffin')], ['van', () => warmCaptivity(inner, 'van')],
      ['shaders', () => { const r = this.renderer; r.setRenderTarget(this.post.composer.renderTarget1); try { r.compile(this.scene, this.camera); } finally { r.setRenderTarget(null); } }],
    ];
    for (const [name, job] of jobs) { step(i++ / jobs.length); await rest(); try { job(); } catch (e) { this.fail(name, e); } }
    this.ctx.movers.push((t, p, r) => this.bumper(p, r)); step(1); await rest();
  }
  /** Threat cars keep bodies out of themselves. */
  bumper(p, r) { for (const c of this.cars) { if (c.held || c.kind === 'van') continue; const s = Math.sin(c.yaw), k = Math.cos(c.yaw), dx = p.x - c.x, dz = p.z - c.z, x = dx * k - dz * s, z = dx * s + dz * k, ox = .95 + r - Math.abs(x), oz = 2.4 + r - Math.abs(z); if (ox <= 0 || oz <= 0) continue; const ex = ox < oz ? (x < 0 ? -ox : ox) : 0, ez = ox < oz ? 0 : z < 0 ? -oz : oz; p.x += ex * k + ez * s; p.z += -ex * s + ez * k; } }

  // ---- starting, ending ------------------------------------------------------------------------------------
  begin(party = null) {
    if (party) lost.world = 0; // everybody in a party lives by the same clock
    this.party = party; this.id = party ? party.id : 'me'; this.player.on = true; document.body.classList.add('in'); this.el.party.hidden = !party; this.ctx.canvas?.focus?.(); if (!touch) this.player.lock();
    if (party) { if (!this.ids.length) this.ids = [this.id]; this.count(); this.mode = 'wait'; this.waitFrom = clock(); this.dark = 1; } else this.start(this.seed(), 0);
  }
  /** Alone: the same client, target and round from the start. With friends: a new round, which everybody follows. */
  restart() { if (!this.R || this.next) return; if (this.party) this.next = { seed: this.seed(), round: Math.min(99999, this.R[1] + 1), at: clock() + .9 }; else this.start(this.R[0], this.R[1]); }
  /** Back to the start screen, with the street as it was found. */
  quit() {
    const P = this.player, party = this.party; this.stop(); this.party = null; if (this.left) this.left(); if (party) try { Promise.resolve(party.leave()).catch(() => {}); } catch { /* it was gone already */ }
    this.friends.clear(); this.mates.clear(); this.ids = []; this.id = 'me'; this.R = this.next = this.over = this.grab = null; this.events.length = 0; this.mode = 'menu'; this.hasPicture = this.picture = this.drawn = this.trigger = this.pressed = this.loading = false; this.fall = this.help = this.pain = this.jolt = 0; this.cue.until = this.pull.until = this.note.until = 0; this.stage = 'calm';
    this.arms?.hide(); this.world.visible = true; this.camera.up.set(0, 1, 0); this.fit(); P.on = false; P.eyes = true; P.place(-17, -88.7, PI); P.pitch = .08; P.dyaw = P.dpitch = 0; this.veil = 1; this.dark = 0; this.el.party.hidden = true; document.body.classList.remove('in');
  }
  seed() { return 1 + Math.floor(Math.random() * 1e9); }
  count() { say(this.el.party, `${Math.max(this.ids.length, this.friends.size + 1)}/4`); }
  /** net.js: the others as they are now, and everybody's id, longest here first. */
  onPlayers(m, ids) {
    for (const id of this.friends.keys()) if (!m.has(id)) { this.wheel.drop(id); this.friends.delete(id); this.mates.delete(id); try { this.strays?.forget(id); } catch (e) { this.fail('strays', e); } }
    for (const [id, q] of m) { const f = this.friends.get(id); if (f) f.take(q); else { const n = new Friend(id, q); n.person = this.plain || 'man'; this.friends.set(id, n); } }
    this.ids = ids; this.count();
  }
  onLost() { this.party = null; this.ids = []; for (const id of this.friends.keys()) { this.wheel.drop(id); try { this.strays?.forget(id); } catch (e) { this.fail('strays', e); } } this.friends.clear(); this.mates.clear(); say(this.el.party, 'Connection lost'); setTimeout(() => { if (!this.party) this.el.party.hidden = true; }, 6000); if (this.mode === 'wait') this.start(this.seed(), 0); }
  rank() { return Math.max(0, this.ids.indexOf(this.party ? this.party.id : this.id)); }
  /** In the same round and awake. Whoever hides the page stops counting after ten seconds and is back with his next word. */
  same(f) { const r = f.g?.r; return !!r && !!this.R && r[0] === this.R[0] && r[1] === this.R[1] && clock() - f.fresh < 10; }

  start(seed, round) {
    this.stop(); this.R = [seed, round]; this.next = null; this.over = null; this.events.length = 0; this.mag = MAG; this.drawn = this.trigger = this.pressed = false; this.stage = 'calm'; this.hasPicture = false; this.picture = false; this.fall = this.help = this.pain = this.jolt = 0; this.grab = null; this.cue.until = this.pull.until = 0; this.note.until = 0; if (this.party) this.id = this.party.id;
    try { this.ctx.fame?.place(seed); } catch (e) { console.error(e); }
    try { this.kind = pickTarget(seed, round); } catch (e) { console.error(e); this.kind = 'man'; } this.plain = this.kind === 'man' && PEOPLE['man#1'] ? 'man#1' : 'man'; this.wheel.me.person = this.plain; for (const f of this.friends.values()) f.person = this.plain;
    if (this.happenings) try { this.happenings.reseed(seed); } catch (e) { this.fail('happenings', e); }
    if (this.brainFails < 3) try { this.brain = new Brain({ seed, round, walkers: this.walkers, happenings: this.happenings, solo: !this.party, collide: this.ctx.collide, movers: this.ctx.movers }); } catch (e) { this.brain = null; this.brainFails++; console.error('Switched off: brain.', e); }
    const { strays, visitors } = this.kits, solo = !this.party;
    if (strays && !this.off.has('strays')) try { this.ctx.walkers = this.everyone || this.walkers; this.strays = new strays.Strays({ scene: this.ctx, seed, solo }); this.strays.people = this.walkers; } catch (e) { this.fail('strays', e); } finally { this.ctx.walkers = this.walkers; }
    if (visitors && !this.off.has('visitors')) try { this.visitors = new visitors.Visitors({ ctx: this.ctx, seed }); } catch (e) { this.fail('visitors', e); }
    const s = this.spawn(this.rank()); this.player.place(s[0], s[1], PI); this.player.pitch = .08; this.player.dyaw = this.player.dpitch = 0;
    this.mode = 'brief'; this.filmDone = false; this.arms?.hide(); this.player.eyes = false; this.world.visible = false; this.veil = this.dark = 0;
    try { this.film = playBriefing({ ctx: this.inner, seed, targetKind: this.kind, onDone: () => { this.filmDone = true; } }); } catch (e) { console.error('Switched off: briefing.', e); this.film = null; this.filmDone = true; }
  }
  stop() {
    this.wheel.clear();
    if (this.film && !this.filmDone) try { this.film.skip(); } catch (e) { console.error(e); } this.film = null; if (this.c) try { this.c.dispose(); } catch (e) { console.error(e); } this.c = null;
    const B = this.brain; this.brain = null; if (B) try { B.dispose(); } catch (e) { console.error(e); } const S = this.strays; this.strays = null; this.fx = null; if (S) try { S.dispose(); } catch (e) { console.error(e); }
    const V = this.visitors; this.visitors = null; if (V && V.dispose) try { V.dispose(); } catch (e) { console.error(e); } if (this.street) this.street.clear(); this.cars.length = this.stuff.length = this.folk.length = 0; this.player.still = false; this.player.slow = 0;
  }
  /** Free pavement near the old place under the statues, a step apart for everybody. */
  spawn(k) {
    const p = { x: 0, z: 0 }, ok = (x, z) => {
      if (isRoad(x, z) || groundY(x, z) > .4) return false; p.x = x; p.z = z; this.ctx.collide.resolve(p, .45); if (Math.abs(p.x - x) + Math.abs(p.z - z) > .01) return false;
      for (const s of TRASH) if (Math.hypot(s.x - x, s.z - z) < (s.r || .6) + 1.1) return false; for (const s of FURNITURE) if (Math.hypot(s.x - x, s.z - z) < (s.r || .4) + .6) return false;
      for (const m of this.ctx.movers) try { m(this.t || 0, p, .45); } catch { /* told elsewhere */ } return Math.abs(p.x - x) + Math.abs(p.z - z) < .05;
    };
    let n = 0; for (let i = 0; i < 260; i++) { const a = i * 2.4, r = .32 * Math.sqrt(i), x = -17 + Math.cos(a) * r * 1.6, z = -88.7 + Math.sin(a) * r * 2.2; if (!ok(x, z)) continue; if (n++ >= k * 7) return [x, z]; } return [-17 + k * .8, -88.7];
  }
  toHunt() { // the film is over: open your eyes in the street
    this.vague = this.film?.vague || 0; this.film = null; this.mode = 'hunt'; this.player.eyes = true; this.player.dyaw = this.player.dpitch = 0; this.pressed = false; this.world.visible = true; this.fit(); this.photograph();
  }
  finish(won) { if (this.over || !this.R) return; this.over = { won, at: clock() }; this.drawn = false; this.grab = null; }

  /** Rounds, falls and who is still standing. */
  referee() {
    const now = clock(), P = this.party;
    if (this.mode === 'wait') { const r = this.leader(-1); if (r) return this.start(r[0], r[1]); const u = now - this.waitFrom, k = this.rank(); if (u > (k === 0 ? 1.4 : 5 + k * 3)) this.start(this.seed(), 0); return; }
    if (!this.R) return;
    if (this.next) { this.dark = 1; if (now >= this.next.at) { const n = this.next; this.start(n.seed, n.round); } return; }
    if (P) { // somebody is further on, or two parties of one have just met
      const r = this.leader(this.R[1]); if (r && (!this.over || now - this.over.at > 2.6)) { this.next = { seed: r[0], round: r[1], at: now + .9 }; return; }
    }
    let up = 0, won = false; for (const f of this.friends.values()) if (this.same(f)) { if (f.s === 'h' || f.s === 'b' || f.s === 'c') up++; if (f.s === 'w' && now - f.since > 1.5) won = true; }
    if (!this.over) { if (won) this.finish(true); else if ((this.mode === 'down' || this.mode === 'out') && !up && now - this.downAt > 2.2) this.finish(false); }
    else if (now - this.over.at > SHOW + this.rank() * 3) this.next = { seed: this.seed(), round: Math.min(99999, this.R[1] + 1), at: now + .9 };
  }
  /** [seed, round] to follow, or null. A higher number always counts, an equal one only from somebody who was here before you. */
  leader(round) {
    let best = null; const mine = this.rank(); for (const f of this.friends.values()) { const r = f.g?.r; if (!r) continue; if (r[1] > round ? !best || r[1] > best[1] : false) best = r; }
    if (!best && this.R) for (const f of this.friends.values()) { const r = f.g?.r, k = this.ids.indexOf(f.id); if (r && r[1] === round && r[0] !== this.R[0] && k >= 0 && k < mine) { best = r; break; } } return best;
  }

  // ---- buttons ---------------------------------------------------------------------------------------------
  act(name, down) {
    if (name === 'picture') { this.picture = down; return; } if (!down) return; const D = this.wheel;
    if (name === 'view') { if (D.on) D.swap(); return; }
    if (name === 'car') { if (D.on) { if (D.phase >= 1) D.leave(); } else if (this.mode === 'hunt' && !this.over && !this.grab && D.enter(D.near(this.t || 0))) { this.drawn = this.trigger = false; this.arms?.hide(); } return; }
    if (D.on && name !== 'press') return;
    if (name === 'press') { if (this.mode === 'brief') { if (this.film && !this.filmDone) try { this.film.skip(); } catch (e) { console.error(e); this.filmDone = true; } return; } this.pressed = true; if (this.grab) this.player.wriggle++; return; }
    if (this.mode === 'held') { if (name === 'fire') this.trigger = true; return; } if (this.mode !== 'hunt' || this.over) return;
    if (name === 'draw' && !this.grab) { this.drawn = !this.drawn; return; } if (name === 'fire' && this.drawn) this.trigger = true; if (name === 'reload' && this.drawn) this.reload();
  }
  reload() { const A = this.arms; if (!A || A.load > 0 || this.mag >= MAG) return; A.locked = this.mag === 0; A.reload(); this.loading = true; }

  // ---- the shot --------------------------------------------------------------------------------------------
  shoot(t) {
    const A = this.arms, now = clock(), B = this.brain; if (!A || !A.ready || this.grab || now - this.lastShot < .20) return; if (this.mag <= 0) { this.reload(); return; }
    this.mag--; this.lastShot = now; A.fire(); this.jolt = Math.max(this.jolt, .5); this.player.pitch = Math.min(1.45, this.player.pitch + .006 + Math.random() * .004);
    const c = this.camera, d = c.getWorldDirection(this.dir), R = this.ray, spread = this.player.speed > .5 ? .004 + this.player.speed * .0035 : .0012, a = Math.random() * TAU, q = Math.random() * spread, y = this.player.yaw;
    R.x = c.position.x; R.y = c.position.y; R.z = c.position.z; R.dx = d.x + Math.cos(y) * Math.cos(a) * q; R.dy = d.y + Math.sin(a) * q; R.dz = d.z - Math.sin(y) * Math.cos(a) * q; const l = Math.hypot(R.dx, R.dy, R.dz); R.dx /= l; R.dy /= l; R.dz /= l;
    let far = this.wall(R), hit = null; for (const w of this.all) { const u = this.body(w, R, t); if (u >= 0 && u < far) { far = u; hit = w; } }
    let what = 'miss'; const stray = hit && hit.stray, m = A.muzzle();
    if (B) try { what = B.shot(t, this.fill(), R, stray ? null : hit, far); } catch (e) { this.fail('brain', e); }
    if (this.strays) try { this.strays.onShot(r2(this.me.x), r2(this.me.z), t); if (stray) { this.strays.hit(hit); this.tell('Wrong person', 2); } } catch (e) { this.fail('strays', e); }
    if (this.visitors) try { this.visitors.onShot(r2(this.me.x), r2(this.me.z), t); } catch (e) { this.fail('visitors', e); }
    if (this.street) {
      const S = this.street, D = Math.min(far, 90); let x = R.x + R.dx * D, yy = R.y + R.dy * D, z = R.z + R.dz * D;
      if (what === 'van') for (const p of S.parked) if (p.id !== null && !p.end) { const u = p.v.ray(R.x, R.y, R.z, R.dx, R.dy, R.dz); if (u > 0) { x = R.x + R.dx * u; yy = R.y + R.dy * u; z = R.z + R.dz * u; _b.set(x, yy, z); p.v.hit(_b); } }
      S.shot(m.x, m.y, m.z, x, yy, z, true); if (!hit && far < 90) S.chips(x, yy, z); const s = Math.sin(y), k = Math.cos(y); S.shells.add(m.x + s * .12 + k * .02, m.y + .01, m.z + k * .12 - s * .02, k * (1.1 + Math.random() * .6), 1.5 + Math.random() * .6, -s * (1.1 + Math.random() * .6), 6);
    }
  }
  /** Metres to the first wall, the red steps or the ground. */
  wall(R) {
    let best = 140; if (R.dy < -1e-4) { const u = (.15 - R.y) / R.dy; if (u > 0) best = Math.min(best, u); }
    const edge = (ax, az, bx, bz, h) => { const ex = bx - ax, ez = bz - az, D = R.dx * ez - R.dz * ex; if (Math.abs(D) < 1e-9) return; const u = ((ax - R.x) * ez - (az - R.z) * ex) / D, v = ((ax - R.x) * R.dz - (az - R.z) * R.dx) / D; if (u > 0 && u < best && v >= 0 && v <= 1 && R.y + R.dy * u < h) best = u; };
    for (const k in BUILDINGS) { const b = BUILDINGS[k], P = b.poly; for (let i = 0; i < P.length; i++) { const a = P[i], c = P[(i + 1) % P.length]; edge(a[0], a[1], c[0], c[1], b.h); } }
    edge(TKTS.x0, TKTS.zTop, TKTS.x1, TKTS.zTop, TKTS.steps * TKTS.rise); edge(TKTS.x0, TKTS.zBack, TKTS.x1, TKTS.zBack, TKTS.steps * TKTS.rise); return best;
  }
  /** Metres to somebody standing there, or -1. */
  body(w, R, t) {
    if (w.x === undefined || w.friend || (w.down !== null && w.down !== undefined && w.down !== false) || (w === this.brain?.target && w.dead) || this.brain?.bends.get(w)?.mode === 'fell') return -1; const animal = String(w.person).startsWith('raccoon'), rad = animal ? .2 : .29, top = animal ? .42 : 1.84;
    const dx = w.x - R.x, dz = w.z - R.z, h = R.dx * R.dx + R.dz * R.dz; if (h < 1e-6) return -1; const u = (dx * R.dx + dz * R.dz) / h; if (u < 0) return -1; const ex = dx - R.dx * u, ez = dz - R.dz * u, off = ex * ex + ez * ez; if (off > rad * rad) return -1;
    const at = Math.max(0, u - Math.sqrt((rad * rad - off) / h)), g = w.py ?? groundY(w.x, w.z), y0 = R.y + R.dy * at - g, y1 = R.y + R.dy * u - g; return Math.max(y0, y1) > 0 && Math.min(y0, y1) < top ? at : -1;
  }

  // ---- what the director of the threats wants ----------------------------------------------------------------
  tell(s, sec) { this.note.s = s; this.note.until = clock() + sec; }
  notice(x, z, level, sec) { const c = this.cue, now = clock(); if (now > c.until || level >= c.level) { c.x = x; c.z = z; c.level = level; c.until = now + sec; } }
  consume(i, t) {
    const P = this.player, now = clock();
    switch (i.type) {
      case 'share': this.events.push({ at: now, e: [++this.n, ...i.e] }); if (this.events.length > 8) this.events.shift(); break;
      case 'warn': this.notice(i.x, i.z, i.level, 1.4 + i.level); break;
      case 'distract': this.pull.x = i.x; this.pull.z = i.z; this.pull.until = now + Math.min(1.3, i.dur || 1); break;
      case 'shot': this.street?.shot(i.x, i.y, i.z, i.tx, i.ty, i.tz); if (i.mine && !i.hit) this.jolt = Math.max(this.jolt, .5); if (i.at === this.id) this.notice(i.x, i.z, .9, 1); break;
      case 'blast': this.street?.blast(i.x, i.z, i.r || 6); this.jolt = Math.max(this.jolt, 1.4 * clamp(1.2 - Math.hypot(i.x - P.x, i.z - P.z) / 40)); break;
      case 'hurt': this.pain = 1; this.jolt = Math.max(this.jolt, 1); this.notice(i.x, i.z, 1, 1.6); if (Number.isFinite(i.px + i.pz)) { P.vx += clamp(i.px * 5, -3, 3); P.vz += clamp(i.pz * 5, -3, 3); } if (i.down) this.goDown(); break;
      case 'grab': this.wheel.leave(true); this.grab = { until: now + (i.dur || 3.4) + 1.2, k: 0 }; this.drawn = false; this.jolt = Math.max(this.jolt, .6); break;
      case 'struggle': if (this.grab) this.grab.k = i.k; break;
      case 'loose': this.grab = null; break;
      case 'taken': this.grab = null; this.take(i); break;
      case 'freed': if (this.c) { if (Number.isFinite(i.x + i.z)) this.back = [i.x, i.z]; this.c.hit(); this.c.free(); } break;
      case 'target': if (i.what === 'down') this.finish(true); break;
      case 'wrong': this.tell('Wrong person', 2.2); break;
      case 'mood': this.stage = i.stage; break;
    }
  }
  goDown() { if (this.mode !== 'hunt') return; this.wheel.leave(true); this.mode = 'down'; this.downAt = clock(); this.help = 0; this.drawn = false; this.grab = null; }
  getUp(t) { this.mode = 'hunt'; this.help = 0; const B = this.brain; if (B) { B.hp = .5; B.lastHurt = t; } }
  take(i) {
    if (this.mode !== 'hunt') return; this.wheel.leave(true); this.drawn = false; this.arms?.hide(); this.back = i.back; const P = this.player;
    try { this.c = startCaptivity({ ctx: this.inner, seed: i.seed, kind: i.kind, ammo: Math.min(MAG, i.ammo), vanSpot: i.vanSpot, target: this.quarry, targetKind: this.kind, hideout: i.kind === 'cell' ? hideoutOf(this.R[0], this.R[1]) : -1 }); } catch (e) { console.error('Switched off: captivity.', e); this.c = null; P.place(i.back[0], i.back[1]); this.veil = 1; this.dark = 0; return; }
    this.spot = i.vanSpot; this.heldAt = clock(); this.mode = 'held'; P.place(i.back[0], i.back[1]); P.eyes = false; P.dyaw = P.dpitch = 0; this.pressed = this.trigger = false;
  }
  /** Out of the cell, the box or the van: back on the pavement. Out of the cell without a cut: you already stand there. */
  release(dead = false) {
    const c = this.c, P = this.player, walked = !dead && !!c && !!c.outside && c.state === 'out'; this.c = null; if (c) { if (c.kind === 'coffin') this.mag = clamp(c.ammo, 0, MAG); try { c.dispose(); } catch (e) { console.error(e); } }
    this.mode = dead ? 'out' : 'hunt'; if (dead) this.downAt = clock(); this.world.visible = true; P.eyes = true; P.place(this.back[0], this.back[1], walked ? 0 : this.back[0] < 0 ? -PI / 2 : PI / 2); P.pitch = 0; P.dyaw = P.dpitch = 0; this.fit(); this.veil = walked ? 0 : 1; this.dark = 0; this.camera.up.set(0, 1, 0);
  }

  // ---- each frame --------------------------------------------------------------------------------------------
  frame(t, dt) {
    const now = clock(); if (now - this.lastFrame > 2) for (const f of this.friends.values()) f.fresh = now; this.lastFrame = now; // it was you who slept, not they
    this.t = t; this.wheel.id = this.id; this.referee(); for (const f of this.friends.values()) { f.step(dt); const near = this.same(f), c = near && f.s === 'h' && f.g.c || null; if (near) this.mates.set(f.id, f.info); else this.mates.delete(f.id); this.wheel.hear(f.id, c, f.person); f.car = !!(c && this.wheel.mates.get(f.id)?.car); }
    if (this.mode === 'brief') this.watch(t, dt); if (this.mode === 'held') this.captive(t, dt); else if (this.mode !== 'brief') this.walk(t, dt);
    this.glass(dt); this.send(); this.renderer.info.reset(); this.post.render(t, dt);
  }
  watch(t, dt) {
    if (this.film && !this.filmDone) try { this.film.update(t, dt, this.camera); } catch (e) { console.error('Switched off: this briefing.', e); try { this.film.skip(); } catch { /* it is closed either way */ } this.filmDone = true; this.inner.bunker?.show(false); }
    U.uTime.value = t; U.uCam.value.copy(this.camera.position); this.hear(t); if (this.filmDone) this.toHunt();
  }
  /** What the others did since the last frame, oldest first. */
  hear(t) {
    if (!this.R) return; for (const f of this.friends.values()) {
      if (!f.g || !this.same(f)) continue; for (const e of f.g.e) {
        if (e[0] <= f.heard) continue; f.heard = e[0]; if (this.brain) try { this.brain.hear(e, f.id); } catch (x) { this.fail('brain', x); }
        if (e[1] === 'bang' && Number.isFinite(e[2] + e[3] + e[4]) && Math.abs(e[2] - t) < 5) { f.shotAt = clock(); { const s = -Math.sin(f.yaw), k = -Math.cos(f.yaw); if (this.mode !== 'brief') this.street?.shot(f.px + s * .7, f.py + 1.36, f.pz + k * .7, f.px + s * 26, f.py + 1.4, f.pz + k * 26); } if (this.strays) try { this.strays.onShot(e[3], e[4], e[2]); } catch (x) { this.fail('strays', x); } if (this.visitors) try { this.visitors.onShot(e[3], e[4], e[2]); } catch (x) { this.fail('visitors', x); } }
      }
      if (this.strays) try { this.strays.hear(f.id, f.g.w); } catch (x) { this.fail('strays', x); }
    }
  }
  fill() {
    const m = this.me, P = this.player; m.id = this.id; m.x = P.x; m.y = P.y; m.z = P.z; m.yaw = P.yaw; m.state = this.mode === 'hunt' && !this.over ? 'hunt' : this.mode === 'held' ? 'held' : 'down'; m.speed = this.mode === 'hunt' ? P.speed : 0; m.drawn = this.drawn && !!this.arms && this.arms.k > .4; m.ammo = this.mag; m.wriggle = P.wriggle; m.busy = this.stage === 'peak'; return m;
  }
  think(t, dt) {
    this.hear(t); if (!this.brain) return; let list; try { list = this.brain.tick(t, dt, this.fill(), this.mates); } catch (e) { this.fail('brain', e); return; }
    for (const i of list) try { this.consume(i, t); } catch (e) { console.error(e); }
  }
  /** The threats' own cars and the shopping cart: in nobody's list of traffic, but as solid as the rest. A van with its door open lets people in and out. */
  solids() {
    const H = this.ctx.hazards, B = this.boxes || (this.boxes = []); let n = 0; const add = (c, hl, hw, v, cart) => { const h = B[n] || (B[n] = { x: 0, z: 0, yaw: 0, v: 0, hl: 0, hw: 0, cart: false }); n++; h.x = c.x; h.z = c.z; h.yaw = c.yaw; h.v = v; h.hl = hl; h.hw = hw; h.cart = cart; H.push(h); };
    for (const c of this.cars) if (!(c.door > .05)) add(c, c.kind === 'van' ? 2.65 : 2.4, c.kind === 'van' ? 1 : .95, c.v || 0, false);
    if (this.strays) for (const a of this.strays.list) if (a.cart && !a.gone && Number.isFinite(a.cart.x + a.cart.z + a.cart.yaw)) add(a.cart, .47, .30, 0, true);
  }
  /** The living street as one camera sees it. */
  scenery(t, dt, camera) {
    this.ctx.hazards.length = 0; this.wheel.hazards();
    for (let i = 0; i < this.ticks.length; i++) try { this.ticks[i](t, dt, camera); } catch (e) { console.error('Switched off: one part of the city.', e); this.ticks.splice(i--, 1); }
    if (this.happenings) try { this.happenings.update(t, dt, camera); } catch (e) { this.fail('happenings', e); }
    this.think(t, dt); const P = this.player, all = this.all, S = this.street; all.length = this.folk.length = this.cars.length = this.stuff.length = 0; for (const w of this.walkers) all.push(w);
    if (this.strays) try { this.fx = this.strays.update(t, dt, this.mode === 'hunt' && !this.over ? this.fill() : null, this.mates, P); } catch (e) { this.fail('strays', e); }
    if (!this.off.has('extras')) {
      for (const f of this.friends.values()) if (this.same(f)) this.pushFolk(f); if (this.happenings) try { this.happenings.actors(t, this.push); } catch (e) { this.fail('happenings', e); }
      if (this.brain) try { this.brain.actors(t, this.pushFolk); this.brain.vehicles(t, this.pushCar); this.brain.things(t, this.pushThing); } catch (e) { this.fail('brain', e); }
      if (this.strays) for (const s of this.strays.list) all.push(s);
      if (this.ctx.traffic?.people) try { this.ctx.traffic.people(t, this.push); } catch (e) { console.error('Switched off: drivers.', e); this.ctx.traffic.people = null; }
      this.wheel.people(this.push);
    }
    if (this.visitors) try { this.visitors.update(t, dt, this.mode === 'hunt' ? this.fill() : null, all); for (const s of this.visitors.list) all.push(s); } catch (e) { this.fail('visitors', e); }
    this.solids(); try { this.crowd.draw(all, t, camera); } catch (e) { this.fail('extras', e); }
    if (S && !this.first) try { S.drive(this.cars, t, dt, camera); for (const w of this.walkers) if (w.holds) S.item(w, w.holds, t, camera.position); for (const w of this.folk) S.item(w, w.friend ? (w.g?.d && w.s === 'h' ? 'pistol' : null) : w.holds, t, camera.position); S.things(this.stuff, camera); S.end(dt); } catch (e) { this.fail('street', e); }
    this.first = this.crowd.frames < 2; // the city draws its shadows on the first frame: nothing that moves may be there yet
  }

  walk(t, dt) {
    const P = this.player, C = this.camera, now = clock(), F = this.fx, dy = P.dyaw, dp = P.dpitch, free = this.mode === 'hunt'; P.dyaw = P.dpitch = 0; this.world.visible = true;
    if (this.grab && now > this.grab.until) this.grab = null; P.still = this.mode !== 'menu' && (!free || !!this.grab); P.slow = free ? Math.max(F ? F.slow : 0, this.pain * .3, this.drawn ? .12 : 0) : 0;
    if (free && F) { P.vx += F.push[0] * dt * 4; P.vz += F.push[1] * dt * 4; P.yaw += F.lookPull[0] * F.lookPull[2] * dt; P.pitch = clamp(P.pitch + F.lookPull[1] * F.lookPull[2] * dt, -1.35, 1.45); if (F.shake > this.jolt * .5) this.jolt = Math.max(this.jolt, F.shake * .5); }
    if (free && !this.drawn && now < this.pull.until && Math.abs(dy) < .004) P.yaw += clamp(turn(P.yaw, Math.atan2(P.x - this.pull.x, P.z - this.pull.z)), -1, 1) * .40 * dt; // something catches the eye; the mouse always wins
    if (this.grab) { P.yaw += Math.sin(now * 6.1) * .10 * dt; this.jolt = Math.max(this.jolt, .25); }
    const D = this.wheel; if (D.on && !free) D.leave(true); D.carry(dt);
    if (D.on) try { P.dyaw = dy; P.dpitch = dp; D.update(t, dt); } catch (e) { console.error(e); D.leave(true); }
    else try { P.update(t, dt, this.walkers); } catch (e) { console.error(e); const p = { x: P.x, z: P.z }, M = this.ctx.movers; for (let i = 0; i < M.length; i++) try { M[i](t, p, .32); } catch { M.splice(i--, 1); } }
    // Down, hurt and shaken: slow curves of a few degrees at most.
    this.pain = Math.max(0, this.pain - dt / 1.5); this.jolt = Math.max(0, this.jolt - dt * 2.2); this.fall = clamp(this.fall + (this.mode === 'down' ? dt / 1.15 : -dt / .9)); const f = smooth(this.fall), j = this.jolt * this.jolt;
    if (this.mode === 'down') this.lie(t, dt); if (this.mode === 'out') this.follow(dt); else { C.position.y -= f * 1.22; C.rotation.x += f * .16 + Math.sin(t * 17) * .006 * j; C.rotation.z += f * .58 + Math.sin(t * 13 + 1) * .008 * j + Math.sin(this.pain * PI) * .018; }
    C.updateMatrixWorld(); U.uTime.value = t; U.uCam.value.copy(C.position); this.sun.follow(C.position.x, C.position.z);
    const A = this.arms; if (A) try { const had = A.load; A.update(dt, C, this.drawn && free && !this.over, P.speed, P.bob, dy, dp, this.mag === 0); if (this.loading && A.load <= 0) { this.loading = false; if (had > 0 && this.drawn && A.k > .9) this.mag = MAG; } } catch (e) { this.fail('arms', e); }
    if (this.trigger) { this.trigger = false; if (free && this.drawn && !this.over) this.shoot(t); }
    this.pressed = false; this.scenery(t, dt, C);
  }
  /** Lying there: a friend who stays close gets you up again. */
  lie(t, dt) { let by = false; const P = this.player; for (const f of this.friends.values()) if (f.s === 'h' && this.same(f) && Math.hypot(f.px - P.x, f.pz - P.z) < REACH) by = true; this.help = clamp(this.help + (by ? dt / HELP : -dt * .5)); if (this.help >= 1 && !this.over) this.getUp(t); }
  /** Lost for this round: over the shoulder of somebody who is still at it. */
  follow(dt) {
    let f = null; for (const q of this.friends.values()) if (q.s === 'h' && this.same(q)) { f = q; break; } const C = this.camera, E = this.eye; if (!f) return;
    const p = this.shoulder || (this.shoulder = { x: 0, z: 0 }); p.x = f.px + Math.sin(f.yaw) * 2.7; p.z = f.pz + Math.cos(f.yaw) * 2.7; this.ctx.collide.resolve(p, .35); if (this.watching !== f.id) { this.watching = f.id; E.set(p.x, f.py + 2.2, p.z); }
    const k = 1 - Math.exp(-dt * 4); E.x += (p.x - E.x) * k; E.y += (f.py + 2.2 - E.y) * k; E.z += (p.z - E.z) * k; C.position.copy(E); C.lookAt(f.px, f.py + 1.35, f.pz);
  }
  captive(t, dt) {
    const c = this.c, P = this.player, I = this.input, C = this.camera; if (!c) { this.release(); return; } P.want(this.w); I.yaw = P.dyaw; I.pitch = P.dpitch; P.dyaw = P.dpitch = 0; I.move[0] = this.w.r; I.move[1] = this.w.f; I.press = this.pressed; I.hold = P.held.has('press'); this.pressed = false;
    try {
      const armed = c.kind === 'coffin' && c.ammo > 0; if (this.trigger) { if (armed) c.shoot(); else I.press = true; } else if (!armed && P.held.has('fire')) I.hold = true; this.trigger = false;
      c.update(t, dt, C, I); this.world.visible = false; U.uTime.value = t; U.uCam.value.copy(C.position);
      const eye = c.feedCam; if (eye) { this.sun.follow(eye.position.x, eye.position.z); this.wheel.carry(dt); this.scenery(t, dt, eye); if (this.c === c) c.feeds(this.renderer, this.scene); this.world.visible = false; }
      else if (c.outside) { this.world.visible = true; this.sun.follow(C.position.x, C.position.z); this.wheel.carry(dt); this.scenery(t, dt, C); } else this.think(t, dt); // the door is open: there is the street
      if (this.c !== c) return; if (c.state === 'out') this.release(); else if (c.state === 'dead') this.release(true);
    } catch (e) { console.error('Switched off: this captivity.', e); this.release(); }
  }

  // ---- the target's picture ------------------------------------------------------------------------------------
  /** One still from the same stage the briefing films on, as sharp or as vague as he showed it. */
  photograph() {
    const S = this.inner.bunker?.displays.photos.R.studio; if (!S) return; const w = 320, h = 400; try {
      const rt = this.photo || (this.photo = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType })); S.target(this.kind, this.vague); S.update(0); S.aim(S.list[0], w / h, 0); renderInto(this.renderer, rt, S.g, S.cam);
      const raw = this.raw || (this.raw = new Uint16Array(w * h * 4)), half = THREE.DataUtils.fromHalfFloat; this.renderer.readRenderTargetPixels(rt, 0, 0, w, h, raw); const g = this.el.pic.getContext('2d'), im = g.createImageData(w, h), D = im.data; let sum = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((h - 1 - y) * w + x) * 4, o = (y * w + x) * 4; for (let k = 0; k < 3; k++) { let v = Math.max(0, half(raw[i + k])) * 1.25; v = clamp((v * (2.51 * v + .03)) / (v * (2.43 * v + .59) + .14)); sum += v; D[o + k] = 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055); } D[o + 3] = 255; }
      g.putImageData(im, 0, 0); this.hasPicture = sum > 1;
    } catch (e) { this.hasPicture = false; console.error('No picture this round.', e); }
  }

  // ---- edges of the view, words, buttons ------------------------------------------------------------------------
  glass(dt) {
    const E = this.el, now = clock(), P = this.player, B = this.brain, hunting = this.mode === 'hunt', playing = hunting && !this.over, hp = B ? B.hp : 1;
    this.veil = clamp(this.veil + clamp(this.dark - this.veil, -dt / .9, dt / .7)); see(E.veil, smooth(this.veil));
    const c = this.cue, on = playing && now < c.until; this.cueK += ((on ? c.level : 0) - this.cueK) * (1 - Math.exp(-dt * (on ? 5 : 1.8))); const a = turn(P.yaw, Math.atan2(P.x - c.x, P.z - c.z)), s = Math.sin(a), back = Math.max(0, -Math.cos(a)), k = this.cueK; // a > 0: to the left
    see(E.left, k * clamp(Math.max(s, 0) + back * .8) * .8); see(E.right, k * clamp(Math.max(-s, 0) + back * .8) * .8); see(E.edge, Math.max(k * .30 + back * k * .25, this.grab ? .55 - this.grab.k * .4 : 0, this.mode === 'down' ? .55 - this.help * .4 : 0)); see(E.hurt, Math.max(this.pain * .7, playing && hp < .55 ? (.55 - hp) * .8 : 0));
    see(E.life, B && (hunting || this.mode === 'down') && !this.over && hp < .985 ? .9 : 0); const q = Math.round(clamp(this.mode === 'down' ? this.help : hp) * 100); if (E.lifeBar.was !== q) { E.lifeBar.was = q; E.lifeBar.style.transform = `scaleX(${q / 100})`; }
    const armed = playing && this.drawn, coffin = this.mode === 'held' && this.c?.kind === 'coffin'; see(E.dot, armed && this.arms?.ready && P.speed < 3.4 ? .8 : 0); see(E.ammo, armed || coffin ? .95 : 0); const m = coffin ? this.c.ammo : this.mag; if (E.ammo.key !== m) { E.ammo.key = m; say(E.ammo, String(m)); }
    mark(E.pic, 'on', this.picture && playing && this.hasPicture);
    say(E.word, this.over ? (this.over.won ? 'Target down' : 'Round lost') : E.word.said || ''); see(E.word, this.over && now - this.over.at > .5 && !this.next ? 1 : 0);
    const h = this.hint(now); if (h) say(E.hint, h); see(E.hint, h ? .95 : 0);
    if (touch) { const D = this.wheel, by = playing && !this.grab && !this.drawn && !D.on && !!D.near(this.t); mark(E.padCar, 'on', by || D.on && D.phase >= 1); say(E.padCar, D.on ? 'Get out' : 'Drive'); mark(E.padHorn, 'on', D.on); mark(E.padView, 'on', D.on); mark(E.padGun, 'on', playing && !this.grab && !D.on); mark(E.padFire, 'on', armed || coffin); mark(E.padPic, 'on', playing && this.hasPicture); const press = this.mode === 'brief' ? 'Skip' : this.grab ? 'Break free' : this.mode === 'held' && this.c?.kind !== 'van' ? 'Push' : ''; mark(E.padPress, 'on', !!press); if (press) say(E.padPress, press); }
  }
  hint(now) {
    if (this.mode === 'menu') return ''; if (this.mode === 'wait') return 'Joining'; if (this.mode === 'brief') return touch ? '' : 'Space: skip'; if (this.over) return this.next ? '' : 'Next round soon'; if (now < this.note.until) return this.note.s;
    if (this.grab) return touch ? 'Tap to break free' : 'Space: break free'; if (this.mode === 'down') return !this.friends.size ? '' : this.help > .02 ? 'Getting up' : 'A friend can help you up'; if (this.mode === 'out') return 'Out for this round';
    if (this.mode === 'held') { const k = this.c?.kind, u = now - this.heldAt; if (u < 3 || u > 13) return ''; return k === 'van' ? 'Wait for help' : k === 'coffin' ? (touch ? 'Fire at the lid, then push' : 'Left mouse: fire. Space: push') : touch ? 'Push' : 'Space: push'; }
    for (const f of this.friends.values()) if (f.s === 'd' && this.same(f) && Math.hypot(f.px - this.player.x, f.pz - this.player.z) < 5) return 'Stay close to help';
    if (this.wheel.on) { const u = this.wheel.age; return touch || !(u < 6) ? '' : 'E: get out. Space: handbrake. C: view'; } if (this.mode === 'hunt' && !this.drawn && !touch && this.wheel.near(this.t)) return 'E: drive'; return '';
  }

  // ---- to the others --------------------------------------------------------------------------------------------
  send() {
    if (!this.party || !this.R) return; const now = clock(); if (now - this.sentAt < .067) return; const E = this.events; while (E.length && now - E[0].at > 6) E.shift(); const M = this.msg, G = M.g, P = this.player, moving = this.mode === 'hunt';
    M.p[0] = r2(P.x); M.p[1] = r2(P.y); M.p[2] = r2(P.z); M.p[3] = r2(turn(0, P.yaw)); M.p[4] = moving && P.speed > .3 ? Math.round(P.speed * 2) / 2 : 0;
    G.r = this.R; G.s = this.over ? (this.over.won ? 'w' : 'l') : { brief: 'b', hunt: 'h', held: 'c', down: 'd', out: 'o' }[this.mode] || 'b'; G.d = this.drawn && moving ? 1 : 0; G.k = Math.floor(Date.now() / 3000) % 1000; G.e = E.map((q) => q.e); G.c = moving ? this.wheel.state() : null; G.w = []; if (this.strays && moving) try { G.w = this.strays.state(); } catch (e) { this.fail('strays', e); }
    const s = JSON.stringify(M); if (s === this.sent && now - this.sentAt < 3) return; this.sent = s; this.sentAt = now; try { this.party.send(JSON.parse(s)); } catch (e) { console.error(e); }
  }
}
