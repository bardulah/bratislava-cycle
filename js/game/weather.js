// Weather + day/night cycle. Seeded for the daily challenge. Pure logic.

import { clamp, lerp, damp } from '../core/utils.js';
import { daylightFactor } from '../render/sky.js';

const WEATHER_TYPES = ['clear', 'wind', 'rain', 'fog'];
const WEATHER_WEIGHTS = [['clear', 40], ['wind', 20], ['rain', 25], ['fog', 15]];

export class Weather {
  constructor(rng) {
    this.rng = rng;
    this.type = 'clear';
    this.intensity = 0;       // smoothed 0..1
    this.targetIntensity = 0;
    this.timer = 25;          // grace period: first 25 s always clear
    this.dayTime = 9.0;       // hours; full 24 h cycle = 4 real minutes
    this.time = 0;
    this.windPhase = rng.range(0, 100);
    this.gust = 0;
    this._justChanged = null;
    // lightning (heavy rain only)
    this.lightningT = rng.range(3, 7);
    this.flash = 0;           // 0..1 screen flash, decays in update
    this._struck = false;
  }

  reset(rng) {
    if (rng) this.rng = rng;
    this.type = 'clear';
    this.intensity = 0;
    this.targetIntensity = 0;
    this.timer = 25;
    this.dayTime = 9.0;
    this.time = 0;
    this._justChanged = null;
    this.lightningT = this.rng.range(3, 7);
    this.flash = 0;
    this._struck = false;
  }

  update(dt) {
    this.time += dt;
    // 24 h in 240 s → 0.1 h per second
    this.dayTime = (this.dayTime + dt * 0.1) % 24;

    this.timer -= dt;
    if (this.timer <= 0) {
      this._pickNext();
      this.timer = this.rng.range(45, 90);
    }

    this.intensity = damp(this.intensity, this.targetIntensity, 0.8, dt);

    // wind gusts: layered sines feel natural
    const t = this.time + this.windPhase;
    this.gust = (0.55 + 0.45 * Math.sin(t * 0.7)) * (0.6 + 0.4 * Math.sin(t * 1.93 + 1.3));
    if (this.type === 'wind') this.gust *= this.intensity;
    else this.gust *= this.intensity * 0.3;

    // lightning in heavy rain
    this.flash = Math.max(0, this.flash - dt * 2.2);
    if (this.type === 'rain' && this.intensity > 0.65) {
      this.lightningT -= dt;
      if (this.lightningT <= 0) {
        this.lightningT = this.rng.range(4, 10);
        this.flash = 1;
        this._struck = true;
      }
    }
  }

  /** True once per lightning strike; call after update(). */
  consumeLightning() {
    const s = this._struck;
    this._struck = false;
    return s;
  }

  _pickNext() {
    // don't repeat the same weather twice in a row
    let next = this.type;
    let guard = 0;
    while (next === this.type && guard++ < 8) {
      const r = this.rng.next() * 100;
      let acc = 0;
      for (const [w, weight] of WEATHER_WEIGHTS) {
        acc += weight;
        if (r <= acc) { next = w; break; }
      }
    }
    this.type = next;
    this.targetIntensity = next === 'clear' ? 0 : this.rng.range(0.55, 1.0);
    this._justChanged = next;
  }

  consumeChange() {
    const c = this._justChanged;
    this._justChanged = null;
    return c;
  }

  // ---- derived quantities ----

  get rainAmount() { return this.type === 'rain' ? this.intensity : 0; }
  get fogAmount() { return this.type === 'fog' ? this.intensity : 0; }
  get windAmount() { return this.type === 'wind' ? this.intensity : 0; }

  /** Signed lateral wind force (-1..1) including gusts. */
  get windForce() {
    if (this.type !== 'wind' && this.intensity < 0.05) return 0;
    const dir = Math.sin((this.time + this.windPhase) * 0.11) > 0 ? 1 : -1;
    return dir * this.gust * (this.type === 'wind' ? 1 : 0.25);
  }

  get daylight() { return daylightFactor(this.dayTime); }
  get isNight() { return this.daylight < 0.35; }

  /** Score multiplier from conditions: night x2, fog x1.5 (stacking, capped). */
  get scoreMult() {
    let m = 1;
    if (this.isNight) m *= 2;
    if (this.fogAmount > 0.4) m *= 1.5;
    return Math.min(m, 3);
  }

  get label() {
    if (this.type === 'rain' && this.intensity > 0.15) return 'rain';
    if (this.type === 'fog' && this.intensity > 0.15) return 'fog';
    if (this.type === 'wind' && this.intensity > 0.15) return 'wind';
    return 'clear';
  }

  get timeLabel() {
    const h = this.dayTime;
    if (h < 5) return 'night';
    if (h < 7.5) return 'dawn';
    if (h < 17) return 'day';
    if (h < 20) return 'dusk';
    return 'night';
  }
}
