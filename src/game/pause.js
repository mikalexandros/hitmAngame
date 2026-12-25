// THE PAUSE MENU. Escape opens and closes it. Alone, the whole city slows to a stop and stands there as a still; with
// friends it plays on behind the menu, because everybody shares the same clock.
const $ = (id) => document.getElementById(id);

/** Seconds that were spent standing still, taken off both clocks: the city's own and the one of this screen. */
export const lost = { world: 0, here: 0 };

const STOP = .45, GO = .6; // seconds from full speed to standing still, and back

export class Pause {
  constructor(play, player) {
    this.play = play; this.player = player; this.open = false; this.rate = 1; this.redraw = false; this.at = 0; this.i = 0; this.sure = false; this.tries = 0;
    this.box = $('pause'); this.list = $('choices'); this.photo = $('photo'); this.items = [$('resume'), $('again'), $('leave')];
    const run = [() => this.close(), () => this.restart(), () => this.quit()];
    this.items.forEach((b, i) => { b.addEventListener('click', () => { if (this.open) { this.pick(i); run[i](); } }); b.addEventListener('focus', () => this.pick(i)); b.addEventListener('pointerenter', (e) => { if (this.open && e.pointerType === 'mouse') b.focus({ preventScroll: true }); }); });
    $('stop').addEventListener('click', () => this.show());
    // While the mouse is caught, browsers keep Escape to themselves and only let the mouse go: that is the sign.
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) this.show(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.show(); if (this.open && this.alone) this.rate = 0; } else this.redraw = true; });
    addEventListener('resize', () => { this.redraw = true; if (this.open) this.pick(this.i, true); });
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!this.open) { if (e.code === 'Escape' && !e.repeat) this.show(); return; }
      if (e.code === 'Escape') { e.preventDefault(); if (!e.repeat && performance.now() - this.at > 250) this.close(); return; } // some browsers report the same press twice
      const step = /^(ArrowDown|KeyS)$/.test(e.code) || (e.code === 'Tab' && !e.shiftKey) ? 1 : /^(ArrowUp|KeyW|Tab)$/.test(e.code) ? -1 : 0;
      if (step) { e.preventDefault(); this.move(step); }
    });
    addEventListener('pointermove', (e) => { if (!this.open || e.pointerType !== 'mouse') return; const s = document.body.style; s.setProperty('--mx', (e.clientX / innerWidth * 2 - 1).toFixed(3)); s.setProperty('--my', (e.clientY / innerHeight * 2 - 1).toFixed(3)); });
  }
  get alone() { return !this.play.party; }

  show() {
    const { play, player } = this; if (this.open || !player.on) return; this.open = true; this.at = performance.now(); player.release(); player.on = false; this.ask(false);
    this.items[1].disabled = !play.R; $('friends').hidden = this.alone;
    const seen = play.hasPicture && play.mode !== 'brief' && play.mode !== 'wait'; this.photo.hidden = !seen; if (seen) this.photo.getContext('2d').drawImage(play.el.pic, 0, 0);
    this.box.inert = false; document.body.classList.add('paused'); if (document.pointerLockElement) document.exitPointerLock(); this.items[0].focus({ preventScroll: true }); this.pick(0, true);
  }
  /** Puts the menu away. back: the player goes on playing. */
  close(back = true) {
    if (!this.open) return; this.open = false; this.box.inert = true; document.body.classList.remove('paused'); if (!back) return;
    this.player.on = true; $('view').focus({ preventScroll: true }); if (matchMedia('(pointer: coarse)').matches) return; this.tries = 4; this.catchMouse();
  }
  /** Just after Escape a browser refuses to catch the mouse again for about a second, so it is asked a few times. */
  catchMouse() {
    if (this.open || !this.player.on || document.pointerLockElement) return; if (this.tries-- <= 0) { this.play.tell('Click to look around', 4); return; }
    this.player.lock(); setTimeout(() => this.catchMouse(), 600);
  }
  restart() {
    const { play } = this; if (!play.R) return; if (!this.alone && !this.sure) { this.ask(true); return; }
    this.close(); play.restart();
  }
  quit() { this.close(false); this.rate = 1; this.play.quit(); $('solo').focus({ preventScroll: true }); }
  /** With friends a new round is a new round for everybody, so it takes a second press. */
  ask(on) { this.sure = on; this.items[1].textContent = on ? 'For everyone?' : 'Restart'; }
  move(d) { const n = this.items.length; let i = this.i; do i = (i + d + n) % n; while (this.items[i].disabled); this.items[i].focus({ preventScroll: true }); }
  /** The neon tube slides to the chosen word and takes its colour. */
  pick(i, force = false) {
    if (i === this.i && !force) return; if (i !== 1 && this.sure) this.ask(false); this.i = i; const b = this.items[i], s = this.box.style; this.items.forEach((q, k) => q.classList.toggle('lit', k === i));
    s.setProperty('--c', b.dataset.c); s.setProperty('--y', b.offsetTop + 'px'); s.setProperty('--h', b.offsetHeight + 'px');
  }

  /** Called once per frame with the real seconds since the last. Returns how fast time runs now: 1 as ever, 0 standing still. */
  step(real) {
    const still = this.open && this.alone, d = Math.min(.05, real); this.rate = still ? Math.max(0, this.rate - d / STOP) : Math.min(1, this.rate + d / GO);
    const k = this.rate * this.rate * (3 - 2 * this.rate), gone = Math.max(0, real) * (1 - k); lost.world += gone; lost.here += gone; return k;
  }
}
