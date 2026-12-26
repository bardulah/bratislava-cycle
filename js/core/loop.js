// Variable-dt game loop with automatic pausing when the tab is hidden
// (visibilitychange) — saves battery and avoids huge delta spikes.
// DOM access only inside start() — safe to import in node.

export class GameLoop {
  /**
   * @param {(dt:number)=>void} update  called once per frame, dt seconds (clamped)
   * @param {()=>void} render           called once per frame after update
   */
  constructor(update, render) {
    this.update = update;
    this.render = render;
    this.running = false;
    this.paused = false;       // user pause
    this.hidden = false;       // tab hidden
    this._raf = null;
    this._last = 0;
    this._onVisibility = null;
    this.onAutoPause = null;   // callback when tab hides mid-run
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._last = performance.now();
    const frame = (now) => {
      if (!this.running) return;
      this._raf = requestAnimationFrame(frame);
      let dt = (now - this._last) / 1000;
      this._last = now;
      if (dt > 0.05) dt = 0.05;   // clamp huge deltas (tab switch, breakpoints)
      if (dt < 0) dt = 0;
      if (this.paused || this.hidden) { this.render(); return; }
      this.update(dt);
      this.render();
    };
    this._raf = requestAnimationFrame(frame);

    this._onVisibility = () => {
      this.hidden = document.hidden;
      this._last = performance.now();
      if (this.hidden && this.onAutoPause) this.onAutoPause();
    };
    document.addEventListener('visibilitychange', this._onVisibility);
  }

  stop() {
    this.running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._onVisibility) document.removeEventListener('visibilitychange', this._onVisibility);
  }

  setPaused(p) {
    this.paused = p;
    if (!p) this._last = performance.now();
  }
}
