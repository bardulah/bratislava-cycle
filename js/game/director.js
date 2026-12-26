// Fair-difficulty director — paces hazard spawning from distance, speed and
// crash history. Pure logic, no DOM access, unit-testable in node.
//
// Difficulty curve: d(x) = 1 - exp(-x / DIFFICULTY_TAU_M), x in meters.
//   d(0) = 0, d(1500) ~= 0.49, d(4000) ~= 0.84, asymptote to 1.
//   Tau = 2200 m keeps the first ~1.5 km at about half difficulty while
//   still ramping hard by 4 km; monotonic non-decreasing by construction.
//
// Fairness rules:
//   - minGapM: spacing that always leaves >= reactionSec at current speed.
//   - nextSpawnGapM: never below minGapM * 0.999 (hard floor), and doubled
//     inside the post-crash grace zone so a crashed player gets an easy
//     150 m stretch to recover.

import { UNITS_PER_M } from '../render/road.js';

export const DIFFICULTY_TAU_M = 2200;   // difficulty curve time constant (m)
export const GRACE_ZONE_M = 150;        // easy zone length after a crash (m)
export const MIN_GAP_FLOOR_M = 12;      // lowest spawn gap ever returned (m)
export const GRACE_GAP_MULT = 2;        // spawn gap multiplier inside grace

export function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

export class Director {
  constructor(rng) {
    this.rng = rng;        // any object with range(a, b) — Rng or a stub
    this.crashM = null;    // distance of the last crash, null before any
  }

  /** Smooth monotonic 0..1 difficulty for a distance in meters (clamped at 0). */
  difficultyAt(distanceM) {
    const d = Math.max(0, distanceM);
    return 1 - Math.exp(-d / DIFFICULTY_TAU_M);
  }

  /**
   * Minimum spacing in meters between consecutive hazards so the player
   * always has >= reactionSec to react at the current speed:
   * (speedUnitsPerSec / UNITS_PER_M) * reactionSec, floored at
   * MIN_GAP_FLOOR_M so slow or stopped players still get sane gaps.
   */
  minGapM(speedUnitsPerSec, reactionSec = 0.9) {
    const gap = (speedUnitsPerSec / UNITS_PER_M) * reactionSec;
    return Math.max(MIN_GAP_FLOOR_M, gap);
  }

  /**
   * Max hazards per 100 m chunk: Math.round(0.6 + 1.6 * clamp01(difficulty)).
   * Pre-round range 0.6..2.2, so the result is 1 for difficulty < 0.5625
   * and 2 above (round(0.6) = 1, round(1.4) = 1 at 0.5, round(2.2) = 2 at 1).
   */
  hazardBudget(difficulty) {
    return Math.round(0.6 + 1.6 * clamp01(difficulty));
  }

  /** Record a crash at distanceM; opens the grace zone. Latest crash wins. */
  registerCrash(distanceM) {
    this.crashM = distanceM;
  }

  /** True while distanceM is inside (crashM, crashM + GRACE_ZONE_M]. */
  inGraceZone(distanceM) {
    return this.crashM !== null &&
      distanceM > this.crashM &&
      distanceM <= this.crashM + GRACE_ZONE_M;
  }

  /** Meters of grace left at distanceM, 0 when outside the zone. */
  graceZoneRemaining(distanceM) {
    if (!this.inGraceZone(distanceM)) return 0;
    return Math.max(0, this.crashM + GRACE_ZONE_M - distanceM);
  }

  /**
   * Next spawn gap in meters. Base = minGapM(speed) * (1.6 - 0.6 * d), so
   * gaps tighten as difficulty rises (factor 1.6 down to 1.0); plus
   * rng.range(0, 8) jitter; doubled while inGraceZone(distanceM).
   * Hard fairness floor: never returns less than minGapM(speed) * 0.999.
   */
  nextSpawnGapM(speedUnitsPerSec, difficulty, distanceM) {
    const minGap = this.minGapM(speedUnitsPerSec);
    const base = minGap * (1.6 - 0.6 * clamp01(difficulty));
    let gap = base + this.rng.range(0, 8);
    if (this.inGraceZone(distanceM)) gap *= GRACE_GAP_MULT;
    return Math.max(gap, minGap * 0.999);
  }
}
