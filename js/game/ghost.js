// Ghost racer recording and replay. Pure logic, with no DOM dependencies.

export const GHOST_VERSION = 1;
export const SAMPLE_HZ = 10;

const SAMPLE_INTERVAL = 1 / SAMPLE_HZ;
const MAX_SAMPLE_VALUES = 6000;
const TIME_EPSILON = 1e-9;

function roundTo(value, scale) {
  return Math.round(value * scale) / scale;
}

function lerp(a, b, amount) {
  return a + (b - a) * amount;
}

export class GhostRecorder {
  constructor() {
    this.reset();
  }

  update(dt, zM, xNorm, speed01) {
    if (this.samples.length >= MAX_SAMPLE_VALUES) return;

    // Hold the state at the start of each interval so sample i aligns with
    // playback time i / SAMPLE_HZ, including the first sample at t=0.
    if (this.held === null) this.held = [zM, xNorm, speed01];
    this.acc += dt;
    while (
      this.acc + TIME_EPSILON >= SAMPLE_INTERVAL &&
      this.samples.length < MAX_SAMPLE_VALUES
    ) {
      this.acc -= SAMPLE_INTERVAL;
      // Avoid retaining a tiny negative remainder after epsilon-based ticks.
      if (this.acc < 0) this.acc = 0;
      this.samples.push(
        roundTo(this.held[0], 10),
        roundTo(this.held[1], 1000),
        roundTo(this.held[2], 100)
      );
      this.held = [zM, xNorm, speed01];
    }
  }

  get data() {
    return {
      v: GHOST_VERSION,
      hz: SAMPLE_HZ,
      samples: this.samples.slice()
    };
  }

  reset() {
    this.samples = [];
    this.acc = 0;
    this.held = null;
  }
}

export class GhostPlayer {
  constructor(data) {
    if (
      !data ||
      typeof data !== 'object' ||
      data.v !== GHOST_VERSION ||
      !Array.isArray(data.samples) ||
      data.samples.length < 6 ||
      data.samples.length % 3 !== 0
    ) {
      throw new Error('bad ghost data');
    }

    this.samples = data.samples.slice();
    this.hz = data.hz || SAMPLE_HZ;
    this.t = 0;
  }

  get duration() {
    return (this.samples.length / 3 - 1) / this.hz;
  }

  update(dt) {
    this.t += dt;

    const count = this.samples.length / 3;
    const position = Math.max(0, Math.min(this.t * this.hz, count - 1));
    const index = Math.floor(position);
    const nextIndex = Math.min(index + 1, count - 1);
    const amount = position - index;
    const offset = index * 3;
    const nextOffset = nextIndex * 3;

    return {
      z: lerp(this.samples[offset], this.samples[nextOffset], amount),
      x: lerp(this.samples[offset + 1], this.samples[nextOffset + 1], amount),
      speed01: lerp(this.samples[offset + 2], this.samples[nextOffset + 2], amount),
      done: this.t >= this.duration
    };
  }

  reset() {
    this.t = 0;
  }
}

export function ghostGapM(playerZM, ghostZM) {
  return ghostZM - playerZM;
}
