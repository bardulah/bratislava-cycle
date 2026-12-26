// Time Attack mode: a fixed 3 km sprint against the clock with checkpoint
// splits and medals. Pure logic, no DOM access, unit-testable in node.
// All distances are in meters, all times in seconds.
//
// Medal pacing rationale: 3000 m at the base top speed (BASE_MAX_SPEED =
// 2800 u/s = 14 m/s, see js/game/player.js) takes 3000 / 14 ~ 214 s of
// perfect riding. Real runs lose time to the standing start, corners,
// cobbles, traffic and crashes, so medal times sit above the perfect time
// with roughly even gaps:
//   gold   240 s  (~12.5 m/s avg, ~12% off perfect - a clean fast run)
//   silver 270 s  (~11.1 m/s avg - a solid run with a few mistakes)
//   bronze 320 s  (~9.4 m/s avg  - a comfortable finish)
// Slower than bronze earns no medal.

import { clamp } from '../core/utils.js';

export const TA_DISTANCE_M = 3000;
export const CHECKPOINT_EVERY_M = 500; // checkpoints at 500, 1000, ..., 3000 (finish)

export const MEDALS = [
  { id: 'gold', sec: 240 },
  { id: 'silver', sec: 270 },
  { id: 'bronze', sec: 320 }
];

/** Checkpoint index 0..6 for a distance in meters (0 = start, 6 = finish). */
export function checkpointIndex(distanceM) {
  return Math.floor(clamp(distanceM, 0, TA_DISTANCE_M) / CHECKPOINT_EVERY_M);
}

/** Medal id for a finish time in seconds, or null when slower than bronze. */
export function medalFor(timeSec) {
  for (const medal of MEDALS) {
    if (timeSec <= medal.sec) return medal.id;
  }
  return null;
}

/** Format seconds as "M:SS.t" (minutes, zero-padded seconds, tenths). */
export function formatTime(sec) {
  // Round to whole tenths first so the carry works: 59.96 -> 600 tenths
  // -> "1:00.0" instead of "0:59.10".
  const tenths = Math.round(Math.max(0, sec) * 10);
  const minutes = Math.floor(tenths / 600);
  const seconds = Math.floor((tenths % 600) / 10);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${tenths % 10}`;
}

/**
 * Difference between a current and a best split in seconds.
 * Positive = slower than best, negative = faster. Null when there is no
 * best split to compare against.
 */
export function splitDiffSec(currentSec, bestSec) {
  if (bestSec === null || bestSec === undefined) return null;
  return currentSec - bestSec;
}

export class TimeAttack {
  /**
   * @param {object|null} best  null or { timeSec, splits: number[] } of the
   *   best previous run: seconds at each checkpoint, index 0 = start.
   */
  constructor(best) {
    this.best = best || null;
    this.reset();
  }

  reset() {
    this.elapsedSec = 0;
    this.finished = false;
    this.finishSec = 0;   // frozen final time, valid once finished
    this.runSplits = [0]; // index 0 = start, then one entry per checkpoint reached
  }

  get elapsed() { return this.elapsedSec; }

  /** Elapsed seconds captured at each checkpoint crossing (index 0 = start 0). */
  get splits() { return this.runSplits.slice(); }

  /**
   * Advance the clock by dt. Time only accumulates while the run is live and
   * still short of the finish; the frame that first reaches TA_DISTANCE_M
   * freezes the final time instead of adding dt, and later frames return that
   * same frozen time.
   *
   * @param {number} dt        frame time in seconds
   * @param {number} distanceM distance covered since the start of the run (m)
   * @returns {{ finished: boolean, timeSec: number, checkpoint: number, splitDiff: number|null }}
   */
  update(dt, distanceM) {
    const checkpoint = checkpointIndex(distanceM);

    if (!this.finished) {
      if (distanceM >= TA_DISTANCE_M) {
        this.finished = true;
        this.finishSec = this.elapsedSec;
      } else {
        this.elapsedSec += dt;
      }
      // Capture a split for every checkpoint index reached so far (one frame
      // can jump across several checkpoints).
      while (this.runSplits.length <= checkpoint) {
        this.runSplits.push(this.elapsedSec);
      }
    }

    const bestSplit = this.best && Array.isArray(this.best.splits)
      ? this.best.splits[checkpoint]
      : undefined;

    return {
      finished: this.finished,
      timeSec: this.finished ? this.finishSec : this.elapsedSec,
      checkpoint,
      splitDiff: splitDiffSec(this.elapsedSec, bestSplit)
    };
  }
}
