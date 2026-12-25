// First-person walking: keyboard + mouse, or two thumbs on a touch screen. play.js decides when the legs, the eyes and the buttons count.
import { groundY, BOUNDS } from './layout.js';

const WALK = 2.0, RUN = 5.2, EYE = 1.66, R = 0.32;
const MOVE = /^(Key[WASD]|Arrow(Up|Down|Left|Right))$/;
const KEYS = { KeyQ: 'draw', KeyR: 'reload', Tab: 'picture', Space: 'press', KeyE: 'press', Enter: 'press' };
const MORE = { KeyE: 'car', KeyF: 'car', KeyC: 'view', KeyV: 'view' }; // the same key may mean something else beside or inside a car

export class Player {
  constructor(camera, dom, col, movers) {
    this.cam = camera; this.dom = dom; this.col = col; this.movers = movers; this.on = false;
    this.x = -17; this.z = -88.7; this.y = groundY(this.x, this.z); this.yaw = Math.PI; this.pitch = 0.08; this.vx = 0; this.vz = 0; this.bob = 0; this.speed = 0;
    this.keys = new Set(); this.stick = null; this.look = null; this.drag = false; this.p = { x: 0, z: 0 };
    /** act(name, down): 'fire' | 'draw' | 'reload' | 'picture' | 'press' | 'car' | 'view' */
    this.act = null;
    this.fend = null;     // (p, y): keeps you out of other people
    this.still = false;   // feet are held
    this.slow = 0;        // 0..1 taken off the walking speed
    this.inside = false;  // sitting in a car: drive.js moves the body and the view
    this.eyes = true;     // false: turning is only counted in dyaw/dpitch (somewhere else than in the street)
    this.dyaw = 0; this.dpitch = 0; // turned since somebody last set them to 0
    this.wriggle = 0;     // fresh movement presses and stick flicks, ever rising
    this.moved = 0; this.noLock = false; this.flick = false; this.touched = -1e9; this.held = new Set();
    camera.rotation.order = 'YXZ';
    const turn = (dx, dy, k) => {
      if (!Number.isFinite(dx + dy) || Math.abs(dx) + Math.abs(dy) > 900) return; // a few browsers jump once when the pointer is caught
      this.dyaw -= dx * k; this.dpitch -= dy * k; if (!this.eyes) return;
      this.yaw -= dx * k; this.pitch = Math.max(-1.35, Math.min(1.45, this.pitch - dy * k));
    };
    const locked = () => document.pointerLockElement === dom;
    addEventListener('keydown', (e) => {
      if (!this.on || e.ctrlKey || e.metaKey || e.altKey) return; if (/^(Arrow|Space|Tab)/.test(e.code)) e.preventDefault(); if (e.repeat) return;
      this.keys.add(e.code); if (MOVE.test(e.code)) this.wriggle++; const a = KEYS[e.code], b = MORE[e.code]; if (a) this.press(a, true); if (b) this.press(b, true);
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); const a = KEYS[e.code], b = MORE[e.code]; if (a) this.press(a, false); if (b) this.press(b, false); });
    addEventListener('blur', () => this.release());
    document.addEventListener('pointerlockchange', () => { if (locked()) this.noLock = false; });
    document.addEventListener('pointerlockerror', () => { this.noLock = true; });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    // Mouse buttons: `mousedown` also reports the second button of two pressed together, `pointerdown` does not.
    dom.addEventListener('mousedown', (e) => {
      if (!this.on || performance.now() - this.touched < 900) return; const had = locked(); this.drag = true; this.moved = 0; if (!had) this.lock();
      if (e.button === 2) this.press('draw', true); else if (e.button === 0 && had) this.press('fire', true);
    });
    addEventListener('mouseup', (e) => {
      if (performance.now() - this.touched < 900) return;
      if (e.button === 2) this.press('draw', false);
      if (e.button === 0) { if (this.on && this.noLock && this.drag && this.moved < 5) this.press('fire', true); this.press('fire', false); } // without a caught pointer a drag looks around and a click fires
      if (!e.buttons) this.drag = false;
    });
    dom.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return; this.touched = performance.now(); if (!this.on) return;
      if (e.clientX < innerWidth * .45 && !this.stick) this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
      else if (!this.look) this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    addEventListener('pointermove', (e) => {
      if (!this.on) return;
      if (e.pointerType === 'mouse') { if (locked() || this.drag) { this.moved += Math.abs(e.movementX) + Math.abs(e.movementY); turn(e.movementX, e.movementY, .0021); } return; }
      const s = this.stick, l = this.look;
      if (s && s.id === e.pointerId) {
        s.dx = Math.max(-1, Math.min(1, (e.clientX - s.x) / 60)); s.dy = Math.max(-1, Math.min(1, (e.clientY - s.y) / 60));
        const m = Math.hypot(s.dx, s.dy); if (m > .7 && !this.flick) { this.flick = true; this.wriggle++; } else if (m < .35) this.flick = false;
      }
      if (l && l.id === e.pointerId) { turn(e.clientX - l.x, e.clientY - l.y, .0055); l.x = e.clientX; l.y = e.clientY; }
    });
    const up = (e) => { if (e.pointerType !== 'mouse') this.touched = performance.now(); if (this.stick?.id === e.pointerId) { this.stick = null; this.flick = false; } if (this.look?.id === e.pointerId) this.look = null; };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  /** One button, whatever it is made of. Also called by the touch buttons. */
  press(name, down) { if (down) { if (this.held.has(name)) return; this.held.add(name); } else if (!this.held.delete(name)) return; if (this.act) this.act(name, down); }
  release() { this.keys.clear(); this.drag = false; this.stick = this.look = null; this.flick = false; for (const n of [...this.held]) this.press(n, false); }
  lock() { try { const p = this.dom.requestPointerLock?.(); p?.catch?.(() => { this.noLock = true; }); } catch { this.noLock = true; /* dragging still turns the view */ } }
  /** Put the player somewhere, standing still. */
  place(x, z, yaw = this.yaw) { this.x = x; this.z = z; this.y = groundY(x, z); this.yaw = yaw; this.vx = this.vz = this.speed = 0; }
  /** -1..1 to the right and forward, as the keys or the left thumb say. */
  want(out) {
    const k = this.keys; let r = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0), f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0), run = k.has('ShiftLeft') || k.has('ShiftRight');
    if (this.stick) { r = this.stick.dx; f = -this.stick.dy; run = Math.hypot(r, f) > .97; }
    if (!this.on) r = f = 0; const l = Math.hypot(r, f); if (l > 1) { r /= l; f /= l; } out.r = r; out.f = f; out.run = run; return out;
  }
  update(t, dt, people) {
    const w = this.want(this.w || (this.w = { r: 0, f: 0, run: false })), r = this.still ? 0 : w.r, f = this.still ? 0 : w.f;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), v = (w.run ? RUN : WALK) * (1 - Math.max(0, Math.min(.9, this.slow))), a = 1 - Math.exp(-dt * 9);
    this.vx += ((r * c - f * s) * v - this.vx) * a; this.vz += ((-r * s - f * c) * v - this.vz) * a;
    const p = this.p; p.x = this.x + this.vx * dt; p.z = this.z + this.vz * dt;
    for (const q of people) { if (q.x === undefined) continue; const dx = p.x - q.x, dz = p.z - q.z, d = dx * dx + dz * dz; if (d < .36 && d > 1e-6 && this.y < 1) { const g = Math.sqrt(d); p.x += dx / g * (.6 - g) * .5; p.z += dz / g * (.6 - g) * .5; } }
    for (const m of this.movers) m(t, p, R); if (this.fend) this.fend(p, this.y);
    this.col.resolve(p, R);
    p.x = Math.max(BOUNDS.xMin, Math.min(BOUNDS.xMax, p.x)); p.z = Math.max(BOUNDS.zMin, Math.min(BOUNDS.zMax, p.z));
    // Kerbs and the red steps can be climbed; anything taller stops you, sliding along it.
    if (Number.isFinite(p.x + p.z)) { if (this.ok(p.x, p.z)) { this.x = p.x; this.z = p.z; } else if (this.ok(p.x, this.z)) this.x = p.x; else if (this.ok(this.x, p.z)) this.z = p.z; } else this.vx = this.vz = 0;
    const g = groundY(this.x, this.z); this.y += (g - this.y) * (1 - Math.exp(-dt * (g > this.y ? 14 : 9)));
    this.speed = Math.hypot(this.vx, this.vz); this.bob += this.speed * dt * 2.1;
    const b = Math.min(1, this.speed / 2);
    this.cam.position.set(this.x + Math.cos(this.bob * .5) * .012 * b * c, this.y + EYE + Math.sin(this.bob) * .018 * b, this.z - Math.cos(this.bob * .5) * .012 * b * s);
    this.cam.rotation.set(this.pitch, this.yaw, 0);
  }
  ok(x, z) { return groundY(x, z) - this.y < .5; }
}
