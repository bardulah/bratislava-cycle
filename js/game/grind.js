// Rail-grind trick logic: hold wheelie over tram rails to grind for points.
// Pure logic — node-testable. The main game (state.js) detects whether the
// player is on a rails decal and feeds the conditions in.

export const GRIND_MIN_SPEED01 = 0.35; // below this speed a grind cannot start/continue
export const GRIND_POINTS_PER_SEC = 60;
export const GRIND_MAX_SEC = 3;         // auto-end long grinds so they stay a trick

/**
 * Tracks one grind at a time.
 * cond = { onRails, wheelieHeld, speed01, grounded }
 */
export class GrindState {
  constructor() {
    this.reset();
  }

  reset() {
    this.active = false;
    this.elapsed = 0;
  }

  /**
   * Advance the grind state.
   * @returns {{ active: boolean, justStarted: boolean, justEnded: boolean, elapsedDelta: number }}
   *   elapsedDelta = seconds of grind time accumulated this call (0 when inactive).
   */
  update(dt, cond) {
    const canGrind = cond.onRails && cond.wheelieHeld
      && cond.speed01 >= GRIND_MIN_SPEED01 && cond.grounded;
    let justStarted = false;
    let justEnded = false;
    let elapsedDelta = 0;

    if (!this.active) {
      if (canGrind) {
        this.active = true;
        this.elapsed = 0;
        justStarted = true;
      } else {
        return { active: false, justStarted: false, justEnded: false, elapsedDelta: 0 };
      }
    }

    if (this.active) {
      if (canGrind && this.elapsed + dt < GRIND_MAX_SEC) {
        this.elapsed += dt;
        elapsedDelta = dt;
      } else {
        // count the partial dt up to the end (or the max-duration cap)
        const remaining = Math.max(0, Math.min(dt, GRIND_MAX_SEC - this.elapsed));
        this.elapsed += remaining;
        elapsedDelta = canGrind ? remaining : 0;
        this.active = false;
        justEnded = true;
      }
    }

    return { active: this.active, justStarted, justEnded, elapsedDelta };
  }
}

/** Points for a slice of grind time; multiplier is the caller's combo/chain mult. */
export function grindPoints(elapsedDeltaSec, multiplier = 1) {
  return GRIND_POINTS_PER_SEC * elapsedDeltaSec * multiplier;
}
