// DRIVING. Any car standing or waiting in the street can be taken; the traffic lends it out (ctx.traffic.claim) and takes it back.
//
//   d = new Drive({ ctx, camera, player, crowd })
//   d.near(t)            the car you could get into now, or null (looked up a few times a second)
//   d.enter(car) / d.leave(force)      d.on: you are in a car (getting in and out included)
//   d.update(t, dt)      instead of player.update() while d.on: reads the same keys and the same thumb, moves car, player and camera
//   d.hazards()          at the start of the street's frame: tells everybody about the moving cars of this party
//   d.people(push)       whoever sits in them; d.state() = what the others must know, or null; d.hear(id, state) = what they told
//
// How it feels. Keys are only on or off, hands and feet are not: every input runs through a short, critically damped spring, quicker to let go than to press.
// The front wheels turn as far as the tyres can hold at that speed, never further, so full lock is always the best line through a corner. The car goes
// where its nose points a moment later (a little drift, more with the handbrake). It never drives through people: it stands on its nose for them.
import { BOUNDS, groundY } from './layout.js';
import { PEOPLE } from './people.js';

const PI = Math.PI, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k, wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x)), smooth = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };
// top speed m/s, push m/s2, grip m/s2, mass (how hard it is to throw about)
const KIND = { taxi: [23, 6.2, 9.2, 1], laxi: [27, 7.8, 9.8, .95], sedan: [25, 6.6, 9.6, 1], suv: [23, 6.0, 8.6, 1.2], van: [20, 4.9, 7.6, 1.4] };
const REVERSE = 6.5, STOP = 11.5;

/** A value that follows another without ever jumping: critically damped. */
class Ease { constructor(x = 0) { this.x = x; this.v = 0; } to(target, rate, dt) { const w = rate, f = this.v + w * (this.x - target), e = Math.exp(-w * dt), d = this.x - target; this.x = target + (d + f * dt) * e; this.v = (f - w * (d + f * dt)) * e; return this.x; } set(x) { this.x = x; this.v = 0; } }

export class Drive {
  constructor({ ctx, camera, player, crowd }) {
    this.ctx = ctx; this.cam = camera; this.player = player; this.crowd = crowd; this.close = []; this.id = 'me'; this.on = false; this.car = null; this.found = null; this.lookAt = 0; this.mates = new Map();
    this.x = this.z = this.y = this.yaw = 0; this.u = 0; this.w = 0; this.r = 0; this.steer = new Ease(); this.gas = new Ease(); this.foot = new Ease(); this.pitch = new Ease(); this.roll = new Ease(); this.high = new Ease(); this.fov = new Ease(62); this.reach = new Ease(6); this.turnK = new Ease();
    this.phase = 0; this.leaving = 0; this.door = 0; this.hit = 0; this.horn = 0; this.view = 0; this.viewK = new Ease(); this.free = 0; this.ly = 0; this.lp = 0; this.cy = 0; this.back = 0; this.p = { x: 0, z: 0 }; this.pose = { x: 0, z: 0, yaw: 0, pitch: 0, roll: 0, steer: 0, v: 0, brake: 0, door: 0, horn: false }; this.input = { r: 0, f: 0, run: false };
    this.from = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }; this.msg = [0, 0, 0, 0, 0, 0]; this.me = this.sitter(); this.haz = { x: 0, z: 0, yaw: 0, v: 0, hl: 2.4, hw: .95, horn: false }; this.start = 0;
  }
  get T() { return this.ctx.traffic || null; }

  // ───────────────────────── in and out ─────────────────────────
  near(t) {
    const P = this.player; if (t - this.lookAt > .2 || t < this.lookAt) { this.lookAt = t; let c = null; try { c = this.T?.nearest(P.x, P.z, 3.6) || null; } catch (e) { console.error(e); }
      if (c) { const s = Math.sin(c.yaw), k = Math.cos(c.yaw), dx = P.x - c.x, dz = P.z - c.z, l = Math.abs(dx * s + dz * k) - (c.len || 4.8) / 2, a = Math.abs(dx * k - dz * s) - (c.hw || .95); if (Math.max(l, a) > 1.5 || Math.abs(c.v || 0) > 3) c = null; } this.found = c; }
    return this.found;
  }
  enter(car) {
    if (this.on || !car) return false; let c = null; try { c = this.T.claim(car.id); } catch (e) { console.error(e); } if (!c) return false;
    this.car = c; this.on = true; this.age = 0; this.found = null; this.x = c.x; this.z = c.z; this.yaw = this.cy = c.yaw; this.u = clamp(car.v || 0, 0, 3); this.w = this.r = 0; this.phase = 0; this.leaving = 0; this.hit = 0; this.ly = this.lp = 0; this.back = 0; this.y = this.level(); this.high.set(this.y); for (const e of [this.steer, this.gas, this.foot, this.pitch, this.roll, this.turnK]) e.set(0); this.viewK.set(this.view); this.reach.set(5.4);
    const C = this.cam, P = this.player; this.from.x = C.position.x; this.from.y = C.position.y; this.from.z = C.position.z; this.from.yaw = P.yaw; this.from.pitch = P.pitch; this.fov.set(C.fov); this.lens = C.fov; P.inside = true; P.vx = P.vz = 0; P.dyaw = P.dpitch = 0; return true;
  }
  /** Out beside the driver's door, or wherever there is room. force: at once (dragged out, hurt, the round is over). */
  leave(force = false) {
    if (!this.on) return; if (!force) { if (!this.leaving) this.leaving = 1e-3; return; }
    const c = this.car, P = this.player, s = Math.sin(this.yaw), k = Math.cos(this.yaw), hw = c.hw + .52, seat = c.seat?.[2] || 0; let spot = null;
    for (const [a, l] of [[hw, seat], [hw, seat - 1.2], [-hw, seat], [-hw, seat - 1.2], [0, -c.len / 2 - .7], [0, c.len / 2 + .7]]) { const x = this.x + k * a + s * l, z = this.z - s * a + k * l; if (this.ctx.collide.clear(x, z, .34) && groundY(x, z) - this.y < .6 && !this.others(x, z, .4)) { spot = [x, z]; break; } }
    if (!spot) { this.p.x = this.x + k * hw; this.p.z = this.z - s * hw; this.ctx.collide.resolve(this.p, .34); spot = [this.p.x, this.p.z]; }
    const yaw = wrap(this.cy + PI + this.ly); try { this.show(0, 1); this.T.release(c.id); } catch (e) { console.error(e); }
    this.on = false; this.car = null; this.leaving = 0; P.inside = false; P.place(spot[0], spot[1], yaw); P.pitch = clamp(P.pitch, -.2, .2); P.dyaw = P.dpitch = 0; this.cam.fov = this.lens; this.cam.updateProjectionMatrix();
  }
  others(x, z, r) { for (const h of this.T?.cars || []) { if (this.car && h.id === this.car.id) continue; const s = Math.sin(h.yaw), k = Math.cos(h.yaw), dx = x - h.x, dz = z - h.z; if (Math.abs(dx * s + dz * k) < h.len / 2 + r && Math.abs(dx * k - dz * s) < h.hw + r) return h; } return null; }
  level() { const c = this.car, s = Math.sin(this.yaw), k = Math.cos(this.yaw), a = c.wheelbase ? c.wheelbase / 2 : 1.4, w = c.hw * .8; let f = 0, b = 0; for (const q of [-w, w]) { f += groundY(this.x + s * a + k * q, this.z + k * a - s * q) / 2; b += groundY(this.x - s * a + k * q, this.z - k * a - s * q) / 2; } this.slope = (b - f) / (a * 2); return (f + b) / 2; }

  // ───────────────────────── each frame ─────────────────────────
  update(t, dt) {
    const P = this.player; this.age += dt; this.phase = Math.min(1, this.phase + dt / .85); const W = P.want(this.input), ready = this.phase > .55 && !this.leaving;
    let r = ready ? W.r : 0, f = ready ? W.f : 0; const slip = ready && P.keys.has('Space'), honk = P.held.has('fire') || P.keys.has('KeyH'); this.horn = honk ? .25 : Math.max(0, this.horn - dt);
    if (this.leaving) { f = Math.abs(this.u) > .2 ? -Math.sign(this.u) : 0; this.leaving += dt; if (Math.abs(this.u) < .6 && this.leaving > .35 || this.leaving > 2.4) { this.leave(true); return; } }
    if (Math.abs(r) < .06) r = 0; const n = Math.max(1, Math.ceil(dt / .017)), h = dt / n; for (let i = 0; i < n; i++) this.step(h, r, f, slip);
    P.x = this.x; P.z = this.z; P.y = this.y; P.speed = Math.min(5, Math.abs(this.u)); P.vx = P.vz = 0; this.hit = Math.max(0, this.hit - dt * 2.4);
    this.door = this.phase < 1 ? Math.sin(PI * clamp(this.phase * 1.25)) : this.leaving && Math.abs(this.u) < 1.2 ? clamp(this.leaving * 3) : 0; this.show(dt); this.look(t, dt);
  }
  step(dt, r, f, slip) {
    const c = this.car, K = KIND[c.kind] || KIND.sedan, L = c.wheelbase || 2.8, v = Math.abs(this.u);
    // Feet. Forward against a rolling car is the brake, and the car only turns round once it stands.
    const going = this.u > .35 ? 1 : this.u < -.35 ? -1 : 0, brake = going && Math.sign(f) === -going ? Math.abs(f) : 0, gas = brake ? 0 : f;
    this.gas.to(gas, Math.abs(gas) > Math.abs(this.gas.x) ? 9 : 16, dt); this.foot.to(brake, brake > this.foot.x ? 15 : 20, dt); const g = this.gas.x, b = clamp(this.foot.x);
    let a = g >= 0 ? g * K[1] * (1 - Math.pow(clamp(this.u / K[0]), 1.7)) : g * K[1] * .75 * (1 - clamp(-this.u / REVERSE)); const roll = (.25 + v * .022 + (Math.abs(g) < .05 ? .9 : 0) + (slip ? 5.5 : 0) + b * STOP) * clamp(v / .35); a -= Math.sign(this.u) * roll;
    const u0 = this.u; this.u += a * dt; if (u0 * this.u < 0 && Math.abs(g) < .05) this.u = 0; if (Math.abs(this.u) < .03 && Math.abs(g) < .03) this.u = 0;
    // Hands. Lock shrinks with speed to exactly what the tyres hold.
    const lock = Math.min(.62, Math.atan(L * K[2] * .92 / Math.max(6, this.u * this.u))), rate = r === 0 ? 11 : r * this.turnK.x > 0 ? 13 : lerp(9, 6.2, clamp(v / 20)); this.turnK.to(-r, rate, dt); this.steer.x = this.turnK.x * lock;
    const grip = K[2] * (slip ? .75 : 1), most = grip / Math.max(2.4, v), want = clamp(this.u * Math.tan(this.steer.x) / L * (slip ? 1.35 : 1), -most, most); this.r += (want - this.r) * (1 - Math.exp(-dt * (slip ? 5 : 11) / K[3]));
    // The nose turns first; the weight follows.
    const dy = this.r * dt; this.yaw = wrap(this.yaw + dy); const cs = Math.cos(dy), sn = Math.sin(dy), u = this.u, w = this.w; this.u = u * cs + w * sn; this.w = (w * cs - u * sn) * Math.exp(-dt * (slip ? 2.1 : 9.5)); // w: speed to the left
    const s = Math.sin(this.yaw), k = Math.cos(this.yaw); this.x += (s * this.u + k * this.w) * dt; this.z += (k * this.u - s * this.w) * dt;
    this.touch(dt);
    const y = this.level(); this.y = this.high.to(y, y > this.high.x ? 17 : 13, dt); this.pitch.to(clamp(-(this.u - u0) / dt * .0055, -.045, .055) + this.slope, 9, dt); this.roll.to(clamp(this.u * this.r * .0065, -.06, .06), 8, dt);
  }
  /** Walls, posts, other cars, people. Discs along the car feel for them, and a small one in each corner. */
  touch(dt) {
    const c = this.car, C = this.ctx.collide, W = c.hw, reach = c.len / 2 - W, p = this.p, B = BOUNDS;
    // Other traffic, and what the street reported a frame ago: scene cars, the threats' cars, a cart.
    const near = this.close; near.length = 0; const add = (h) => { if (h.id !== c.id && h !== this.haz && Math.abs(h.x - this.x) + Math.abs(h.z - this.z) < 14 + (h.hl ?? h.len / 2)) near.push(h); };
    for (const h of this.T?.cars || []) add(h); for (const h of this.ctx.hazards || []) if (h.cart || Math.abs(h.x - this.x) + Math.abs(h.z - this.z) > 2) add(h); // nearer than that it is this very car
    for (let i = 0; i < 9; i++) {
      const corner = i > 4, R = corner ? .30 : W, l = corner ? (i < 7 ? 1 : -1) * (c.len / 2 - R) : reach * (1 - i / 2), b = corner ? (i % 2 ? 1 : -1) * (W - R) : 0, s = Math.sin(this.yaw), k = Math.cos(this.yaw), x = this.x + s * l + k * b, z = this.z + k * l - s * b; p.x = x; p.z = z; C.resolve(p, R); let vx = 0, vz = 0;
      for (const h of near) { const hl = h.hl ?? h.len / 2, hs = Math.sin(h.yaw), hk = Math.cos(h.yaw), dx = p.x - h.x, dz = p.z - h.z, q = dx * hs + dz * hk, a = dx * hk - dz * hs, oq = hl + R - Math.abs(q), oa = h.hw + R - Math.abs(a); if (oq <= 0 || oa <= 0) continue; if (oa < oq) { const g = a < 0 ? -oa : oa; p.x += hk * g; p.z -= hs * g; } else { const g = q < 0 ? -oq : oq; p.x += hs * g; p.z += hk * g; } vx = hs * (h.v || 0); vz = hk * (h.v || 0); }
      p.x = clamp(p.x, B.xMin + R, B.xMax - R); p.z = clamp(p.z, B.zMin + R, B.zMax - R);
      if (groundY(p.x + s * Math.sign(l) * R * .8, p.z + k * Math.sign(l) * R * .8) - this.y > .42) p.z += .02; // steps are not a road: the red ones fall away to the south
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz); if (d < 1e-5) continue; const nx = dx / d, nz = dz / d; this.x += dx; this.z += dz;
      const X = s * this.u + k * this.w - vx, Z = k * this.u - s * this.w - vz, into = X * nx + Z * nz; if (into >= 0) continue; const e = 1.12, tx = X - nx * into * e, tz = Z - nz * into * e, rub = Math.exp(-dt * 1.6), Vx = tx * rub + vx, Vz = tz * rub + vz; this.u = Vx * s + Vz * k; this.w = Vx * k - Vz * s;
      // A glancing blow turns the car along the wall instead of nailing it there.
      const side = nx * k - nz * s; this.yaw = wrap(this.yaw + clamp(side * Math.sign(l) * d * .9, -.05, .05)); this.r += clamp(side * Math.sign(l) * -into * .05, -.25, .25); this.hit = Math.max(this.hit, clamp(-into / 9)); if (Math.abs(this.u) < .15) this.u = 0;
    }
    // Somebody before the bumper: whatever the foot does, the car stops for them.
    if (Math.abs(this.u) > .2 && this.crowd?.ahead) { const g = this.crowd.ahead(this.x, this.z, this.yaw + (this.u < 0 ? PI : 0), c.len / 2, c.hw, this.player); if (g < 18) { const top = Math.sqrt(Math.max(0, g - .35) * 2 * 10); if (Math.abs(this.u) > top) this.u = Math.sign(this.u) * Math.max(top, Math.abs(this.u) - 21 * dt); } }
  }
  show(dt, stop = 0) {
    const o = this.pose; o.x = this.x; o.z = this.z; o.y = this.y; o.yaw = this.yaw; o.pitch = this.pitch.x; o.roll = this.roll.x; o.steer = this.steer.x; o.v = stop ? 0 : this.u; o.brake = this.foot.x > .15 || this.leaving ? 1 : 0; o.door = this.door; o.horn = this.horn > 0; try { this.T.pose(this.car.id, o); } catch (e) { console.error(e); }
  }

  // ───────────────────────── eyes ─────────────────────────
  swap() { this.view = this.view ? 0 : 1; }
  look(t, dt) {
    const C = this.cam, P = this.player, c = this.car, dy = P.dyaw, dp = P.dpitch; P.dyaw = P.dpitch = 0; const v = Math.abs(this.u);
    if (Math.abs(dy) + Math.abs(dp) > .0008) { this.free = 1.1; this.ly = clamp(this.ly + dy, -2.7, 2.7); this.lp = clamp(this.lp + dp, -.55, .5); } else this.free = Math.max(0, this.free - dt);
    if (!this.free && v > 1.5) { const k = Math.exp(-dt * 2.6); this.ly *= k; this.lp *= k; } // the view comes back to the road by itself
    this.back += ((this.u < -1.2 ? 1 : 0) - this.back) * (1 - Math.exp(-dt * 2.2)); // reversing: the outside camera swings round a little
    const e = this.viewK.to(this.view, 7, dt), s0 = Math.sin(this.yaw), k0 = Math.cos(this.yaw); this.cy = wrap(this.cy + wrap(this.yaw + this.r * .10 - this.cy) * (1 - Math.exp(-dt * (3.4 + v * .12))));
    // Outside: behind and above, further back the faster it goes, never inside a wall.
    const a = this.cy + this.ly + this.back * .45, s = Math.sin(a), k = Math.cos(a), far = c.len * .5 + 3.5 + v * .055, hx = this.x + s0 * .4, hz = this.z + k0 * .4, up = this.y + 1.45, d = far * Math.max(.10, Math.min(this.tall(hx, hz, -s * far, -k * far), this.ctx.collide.sweep(hx, hz, hx - s * far, hz - k * far, .3))); this.reach.to(d, d < this.reach.x ? 14 : 3.5, dt);
    if (this.reach.x > d && !this.ctx.collide.clear(hx - s * this.reach.x, hz - k * this.reach.x, .15)) this.reach.set(d); const D = this.reach.x, tilt = .13 - this.lp; // close to a wall it looks down over the roof
    let x = hx - s * D * Math.cos(tilt), y = Math.max(up + D * Math.sin(tilt) + .35 + Math.max(0, 2.2 - D) * .6, groundY(hx - s * D, hz - k * D) + .5), z = hz - k * D * Math.cos(tilt), yaw = a + PI, pitch = Math.max(-.85, -Math.atan2(y - up, D * Math.cos(tilt)) + .035);
    // Inside: the driver's eyes.
    if (e > .002) { const E = c.eye || [.38, 1.2, .1], i = smooth(e), lean = this.u * this.r * -.006, ex = this.x + k0 * (E[0] + lean) + s0 * E[2], ez = this.z - s0 * (E[0] + lean) + k0 * E[2], ey = this.y + E[1] - E[2] * this.pitch.x; x = lerp(x, ex, i); y = lerp(y, ey, i); z = lerp(z, ez, i); yaw += wrap(this.yaw + PI + this.ly + this.r * .10 - yaw) * i; pitch = lerp(pitch, this.lp - this.pitch.x * .6 - .02, i); }
    const q = smooth(this.phase / .8); if (q < 1) { const F = this.from; x = lerp(F.x, x, q); y = lerp(F.y, y, q); z = lerp(F.z, z, q); yaw = F.yaw + wrap(yaw - F.yaw) * q; pitch = lerp(F.pitch, pitch, q); }
    const j = this.hit * this.hit * .05 + v * v * .0000035, n = (f, o) => Math.sin(t * f + o) * j; C.position.set(x, y + n(31, 0), z); C.rotation.set(pitch + n(27, 1), yaw + n(23, 2), this.roll.x * (e > .5 ? -.5 : -.18) + n(19, 3)); P.yaw = wrap(yaw); P.pitch = clamp(pitch, -1.2, 1.2);
    const lens = this.lens + 9 * smooth(v / 25); this.fov.to(lens, 4, dt); if (Math.abs(C.fov - this.fov.x) > .04) { C.fov = this.fov.x; C.updateProjectionMatrix(); }
    this.inside = e > .5 && q > .9;
  }
  /** 0..1 of the way (dx, dz) that is free of buses, coaches and vans; over anything lower the camera looks anyway. */
  tall(x, z, dx, dz) {
    let best = 1; for (const h of this.close) {
      if (h.cart || (h.hl ?? h.len / 2) < 2.6) continue; const s = Math.sin(h.yaw), k = Math.cos(h.yaw), ox = x - h.x, oz = z - h.z, L = (h.hl ?? h.len / 2) + .4, W = h.hw + .4, p = [ox * s + oz * k, ox * k - oz * s], q = [dx * s + dz * k, dx * k - dz * s]; let a = 0, b = 1, hit = true;
      for (let i = 0; i < 2; i++) { const R = i ? W : L; if (Math.abs(q[i]) < 1e-6) { if (Math.abs(p[i]) > R) hit = false; continue; } let u = (-R - p[i]) / q[i], v = (R - p[i]) / q[i]; if (u > v) [u, v] = [v, u]; a = Math.max(a, u); b = Math.min(b, v); }
      if (hit && a < b && a > 0 && a < best) best = a;
    } return best;
  }
  /** The window was resized: the street's own lens is another one now. */
  relens() { this.lens = this.cam.fov; this.fov.set(this.lens); }

  // ───────────────────────── the others ─────────────────────────
  hazards() {
    const H = this.ctx.hazards; if (!H) return; if (this.on) { const h = this.haz, c = this.car; h.x = this.x; h.z = this.z; h.yaw = this.yaw; h.v = this.u; h.hl = c.len / 2; h.hw = c.hw; h.horn = this.horn > 0; h.id = c.id; H.push(h); }
    for (const m of this.mates.values()) if (m.car) H.push(m.haz);
  }
  sitter() { const d = this, w = { person: 'man', driver: true, inCar: true, seat: null, at(t, o) { const s = w.seat; if (!s) { o.hide = true; return; } const K = PEOPLE[w.person].clips, S = s.car.seat || [.36, .5, .1], q = Math.sin(s.yaw), k = Math.cos(s.yaw), clip = K.seatDrive ? 'seatDrive' : 'sit' in K ? 'sit' : 'stand'; o.pin = true; o.x = s.x + k * S[0] + q * S[2]; o.y = s.y + S[1]; o.z = s.z - q * S[0] + k * S[2]; o.yaw = s.yaw; o.clip = clip; o.phase = t / (K[clip].dur || 3); o.clip2 = null; o.mix = 0; } }; return w; }
  people(push) {
    if (this.on && this.phase > .5 && !this.inside) { this.me.seat = this; push(this.me); }
    for (const m of this.mates.values()) if (m.car) push(m.who);
  }
  /** [id, x, z, heading, steering, speed]: one more field in the message about you. */
  state() { if (!this.on || this.phase < .3) return null; const m = this.msg, r = (v) => Math.round(v * 100) / 100; m[0] = this.car.id; m[1] = r(this.x); m[2] = r(this.z); m[3] = r(this.yaw); m[4] = r(this.steer.x); m[5] = r(this.u); return m; }
  hear(id, v, person) {
    let m = this.mates.get(id); if (!v) { if (m) this.drop(id); return; } if (this.on && this.car.id === v[0]) { if (m && m.key !== v[0]) { this.drop(id); m = null; } if (!(id < this.id)) return; this.leave(true); } // two hands on one door: both screens let the same one have it
    if (m && m.key !== v[0]) { this.drop(id); m = null; }
    if (!m) { let car = null; try { car = this.T?.claim(v[0]) || null; } catch (e) { console.error(e); } m = { key: v[0], car, x: v[1], z: v[2], yaw: v[3], y: groundY(v[1], v[2]), steer: 0, u: 0, to: v, age: 0, tries: 0, roll: 0, who: this.sitter(), haz: { x: v[1], z: v[2], yaw: v[3], v: 0, hl: (car?.len || 4.8) / 2, hw: car?.hw || .95 }, pose: { ...this.pose } }; m.who.seat = m; this.mates.set(id, m); }
    if (m.to !== v) { m.to = v; m.age = 0; if (!m.car && m.tries++ < 20) try { m.car = this.T?.claim(v[0]) || null; if (m.car) { m.haz.hl = m.car.len / 2; m.haz.hw = m.car.hw; m.x = v[1]; m.z = v[2]; m.yaw = v[3]; } } catch (e) { console.error(e); } } if (person) m.who.person = person;
  }
  drop(id) { const m = this.mates.get(id); if (!m) return; this.mates.delete(id); if (m.car) try { this.T.release(m.key); } catch (e) { console.error(e); } }
  /** Friends' cars: carried on along their last known course, then drawn gently to the next word. */
  carry(dt) {
    for (const m of this.mates.values()) {
      const v = m.to; m.age += dt; if (!m.car) continue; const a = Math.min(m.age, .4), tx = v[1] + Math.sin(v[3]) * v[5] * a, tz = v[2] + Math.cos(v[3]) * v[5] * a, k = Math.hypot(tx - m.x, tz - m.z) > 9 ? 1 : 1 - Math.exp(-dt * 9), y0 = m.yaw;
      m.x += (tx - m.x) * k; m.z += (tz - m.z) * k; m.yaw = wrap(m.yaw + wrap(v[3] - m.yaw) * k); m.y += (groundY(m.x, m.z) - m.y) * (1 - Math.exp(-dt * 12)); m.steer += (v[4] - m.steer) * k; m.u += (v[5] - m.u) * k; m.roll += (clamp(m.u * wrap(m.yaw - y0) / Math.max(dt, .004) * .0065, -.06, .06) - m.roll) * (1 - Math.exp(-dt * 6));
      const o = m.pose, h = m.haz; h.x = o.x = m.x; h.z = o.z = m.z; h.yaw = o.yaw = m.yaw; o.y = m.y; h.v = o.v = m.u; o.steer = m.steer; o.roll = m.roll; o.pitch = 0; o.brake = Math.abs(v[5]) < Math.abs(m.u) - .8 ? 1 : 0; o.door = 0; o.horn = false; try { this.T.pose(m.key, o); } catch (e) { console.error(e); }
    }
  }
  /** Everything back where it belongs. */
  clear() { if (this.on) this.leave(true); for (const id of [...this.mates.keys()]) this.drop(id); this.found = null; }
}
