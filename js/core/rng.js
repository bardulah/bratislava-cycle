// Seeded RNG (mulberry32) — deterministic runs for the daily challenge
// and reproducible world generation. Pure — no DOM access.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** RNG with convenience helpers bound to a seed. */
export class Rng {
  constructor(seed) {
    this.seed = seed >>> 0;
    this._next = mulberry32(this.seed);
  }
  /** float in [0,1) */
  next() { return this._next(); }
  /** float in [min,max) */
  range(min, max) { return min + this._next() * (max - min); }
  /** integer in [min,max] inclusive */
  int(min, max) { return Math.floor(this.range(min, max + 1)); }
  /** true with probability p */
  chance(p) { return this._next() < p; }
  pick(arr) { return arr[Math.floor(this._next() * arr.length) % arr.length]; }
  /** signed float in [-mag, mag) */
  sign(mag = 1) { return (this._next() * 2 - 1) * mag; }
}
