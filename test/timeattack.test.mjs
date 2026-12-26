// Time attack mode tests — run with: node test/timeattack.test.mjs

import assert from 'node:assert/strict';
import {
  TA_DISTANCE_M,
  CHECKPOINT_EVERY_M,
  MEDALS,
  checkpointIndex,
  medalFor,
  formatTime,
  splitDiffSec,
  TimeAttack
} from '../js/game/timeattack.js';

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name}\n      ${e.message}`);
  }
}

// Ride the clock forward in fixed steps of `stepM` meters per `dt` seconds
// until the run finishes (or `maxSteps` is hit). Returns the last result.
function ride(ta, stepM, dt, maxSteps = 10000, startM = 0) {
  let distanceM = startM;
  let result = null;
  for (let i = 0; i < maxSteps; i++) {
    distanceM += stepM;
    result = ta.update(dt, distanceM);
    if (result.finished) break;
  }
  return { result, distanceM };
}

console.log('\n== timeattack constants ==');
test('constants and medal table', () => {
  assert.equal(TA_DISTANCE_M, 3000);
  assert.equal(CHECKPOINT_EVERY_M, 500);
  assert.deepEqual(MEDALS, [
    { id: 'gold', sec: 240 },
    { id: 'silver', sec: 270 },
    { id: 'bronze', sec: 320 }
  ]);
});

console.log('\n== checkpointIndex ==');
test('checkpointIndex boundaries', () => {
  assert.equal(checkpointIndex(0), 0);
  assert.equal(checkpointIndex(499), 0);
  assert.equal(checkpointIndex(499.999), 0);
  assert.equal(checkpointIndex(500), 1);
  assert.equal(checkpointIndex(1000), 2);
  assert.equal(checkpointIndex(2500), 5);
  assert.equal(checkpointIndex(2999), 5);
  assert.equal(checkpointIndex(3000), 6);
  assert.equal(checkpointIndex(-50), 0);
  assert.equal(checkpointIndex(123456), 6);
});
test('checkpointIndex stays an integer within 0..6', () => {
  for (let m = -100; m <= 3100; m += 7) {
    const idx = checkpointIndex(m);
    assert.ok(Number.isInteger(idx) && idx >= 0 && idx <= 6, `m=${m} idx=${idx}`);
  }
});

console.log('\n== medalFor ==');
test('medalFor boundaries', () => {
  assert.equal(medalFor(0), 'gold');
  assert.equal(medalFor(239.9), 'gold');
  assert.equal(medalFor(240), 'gold');
  assert.equal(medalFor(240.1), 'silver');
  assert.equal(medalFor(270), 'silver');
  assert.equal(medalFor(270.1), 'bronze');
  assert.equal(medalFor(320), 'bronze');
  assert.equal(medalFor(320.1), null);
  assert.equal(medalFor(9999), null);
});

console.log('\n== formatTime ==');
test('formatTime formats M:SS.t', () => {
  assert.equal(formatTime(0), '0:00.0');
  assert.equal(formatTime(59.94), '0:59.9');
  assert.equal(formatTime(61), '1:01.0');
  assert.equal(formatTime(600), '10:00.0');
  assert.equal(formatTime(65.43), '1:05.4');
});
test('formatTime rounds tenths with carry', () => {
  assert.equal(formatTime(59.96), '1:00.0'); // 599.6 -> 600 tenths
  assert.equal(formatTime(9.99), '0:10.0');  // 99.9 -> 100 tenths
  assert.equal(formatTime(59.94), '0:59.9'); // 599.4 -> 599 tenths
});

console.log('\n== splitDiffSec ==');
test('splitDiffSec sign and null handling', () => {
  assert.equal(splitDiffSec(100, 90), 10);   // positive = slower
  assert.equal(splitDiffSec(90, 100), -10);  // negative = faster
  assert.equal(splitDiffSec(5, 5), 0);
  assert.equal(splitDiffSec(100, null), null);
  assert.equal(splitDiffSec(100, undefined), null);
  assert.equal(splitDiffSec(100), null);
});

console.log('\n== TimeAttack ==');
test('constructor accepts null or missing best', () => {
  const a = new TimeAttack(null);
  const b = new TimeAttack();
  assert.equal(a.best, null);
  assert.equal(b.best, null);
  assert.equal(a.elapsed, 0);
  assert.deepEqual(a.splits, [0]);
});

test('elapsed accumulates while running', () => {
  const ta = new TimeAttack(null);
  const r1 = ta.update(0.5, 0);
  assert.equal(ta.elapsed, 0.5);
  assert.equal(r1.timeSec, 0.5);
  assert.equal(r1.finished, false);
  assert.equal(r1.checkpoint, 0);
  const r2 = ta.update(0.25, 10);
  assert.equal(ta.elapsed, 0.75);
  assert.equal(r2.timeSec, 0.75);
  assert.deepEqual(ta.splits, [0]); // no checkpoint crossed yet
});

test('finishes exactly at 3000 m, finish frame adds no dt', () => {
  const ta = new TimeAttack(null);
  const before = ta.update(1 / 60, 2999);
  assert.equal(before.finished, false);
  assert.equal(before.checkpoint, 5);
  const at = ta.update(1 / 60, 3000);
  assert.equal(at.finished, true);
  assert.equal(at.checkpoint, 6);
  assert.equal(at.timeSec, before.timeSec); // clock froze instead of adding dt
  assert.equal(ta.elapsed, before.timeSec);
});

test('time freezes on further updates after finishing', () => {
  const ta = new TimeAttack(null);
  const { result, distanceM } = ride(ta, 10, 1 / 60);
  assert.equal(result.finished, true);
  assert.equal(distanceM, 3000);
  assert.equal(result.checkpoint, 6);
  const finalTime = result.timeSec;
  assert.ok(Math.abs(finalTime - 299 / 60) < 1e-9, `timeSec=${finalTime}`);

  const after = ta.update(10, 5000);
  assert.equal(after.finished, true);
  assert.equal(after.timeSec, finalTime);
  assert.equal(ta.elapsed, finalTime);

  // endless-loop wrap of distanceM must not restart or advance the clock
  const wrapped = ta.update(10, 20);
  assert.equal(wrapped.finished, true);
  assert.equal(wrapped.timeSec, finalTime);
});

test('splits recorded at each 500 m crossing', () => {
  const ta = new TimeAttack(null);
  const { result } = ride(ta, 10, 1 / 60);
  assert.equal(result.finished, true);

  const splits = ta.splits;
  assert.equal(splits.length, 7); // start + checkpoints at 500..3000
  assert.equal(splits[0], 0);
  // 10 m per 1/60 s step => each 500 m checkpoint lands on a 50-step boundary
  for (let k = 1; k <= 5; k++) {
    assert.ok(Math.abs(splits[k] - (k * 50) / 60) < 1e-9, `split ${k}=${splits[k]}`);
  }
  // the finish frame adds no dt, so the last split is 299 frames in
  assert.ok(Math.abs(splits[6] - 299 / 60) < 1e-9, `finish split=${splits[6]}`);
  for (let k = 1; k < splits.length; k++) {
    assert.ok(splits[k] >= splits[k - 1], 'splits are monotonic');
  }
});

test('splits getter returns a copy', () => {
  const ta = new TimeAttack(null);
  ta.update(0.1, 500);
  const s = ta.splits;
  assert.deepEqual(s, [0, 0.1]);
  s.push(999);
  assert.equal(ta.splits.length, 2);
});

test('splitDiff is null without a best run', () => {
  const ta = new TimeAttack(null);
  const r = ta.update(0.25, 750);
  assert.equal(r.splitDiff, null);
  assert.equal(r.checkpoint, 1);
  assert.equal(r.finished, false);
  assert.equal(r.timeSec, 0.25);
  assert.equal(new TimeAttack().update(0.25, 750).splitDiff, null);
});

test('splitDiff compares against provided best splits', () => {
  const best = { timeSec: 6, splits: [0, 1, 2, 3, 4, 5, 6] };
  const ta = new TimeAttack(best);
  const dt = 1 / 60;
  let distanceM = 0;
  let result = null;
  for (let i = 0; i < 50; i++) {
    distanceM += 10;
    result = ta.update(dt, distanceM);
  }
  assert.equal(result.checkpoint, 1);
  // 50 steps in => elapsed 50/60 s vs best split 1 s => ahead (negative)
  assert.ok(Math.abs(result.splitDiff - (50 / 60 - 1)) < 1e-9);
  assert.ok(result.splitDiff < 0, 'ahead of best pace => negative diff');

  const fin = ride(ta, 10, dt, 250, 500); // continue from the 500 m checkpoint
  assert.equal(fin.result.finished, true);
  assert.equal(fin.result.checkpoint, 6);
  // final diff vs best.splits[6] = 6 s
  assert.ok(Math.abs(fin.result.splitDiff - (299 / 60 - 6)) < 1e-9);
});

test('splitDiff is positive when slower than best', () => {
  const best = { timeSec: 3, splits: [0, 0.5, 1, 1.5, 2, 2.5, 3] };
  const ta = new TimeAttack(best);
  const r = ta.update(1, 500); // 1 s elapsed at the 500 m checkpoint
  assert.equal(r.checkpoint, 1);
  assert.equal(r.splitDiff, 0.5); // 1 - 0.5, positive = slower
});

test('splitDiff is null when best has no split for the checkpoint', () => {
  const ta = new TimeAttack({ timeSec: 10, splits: [0, 1] });
  const r1 = ta.update(0.1, 500); // checkpoint 1, best has a split
  assert.equal(typeof r1.splitDiff, 'number');
  const r2 = ta.update(0.1, 1000); // checkpoint 2, best.splits[2] missing
  assert.equal(r2.checkpoint, 2);
  assert.equal(r2.splitDiff, null);
});

test('reset clears the run but keeps the best', () => {
  const best = { timeSec: 6, splits: [0, 1, 2, 3, 4, 5, 6] };
  const ta = new TimeAttack(best);
  ride(ta, 10, 1 / 60);
  assert.ok(ta.elapsed > 0);
  assert.equal(ta.splits.length, 7);

  ta.reset();
  assert.equal(ta.elapsed, 0);
  assert.deepEqual(ta.splits, [0]);
  assert.equal(ta.best, best);

  const r = ta.update(0.5, 0);
  assert.equal(r.finished, false);
  assert.equal(r.timeSec, 0.5);
  assert.equal(ta.elapsed, 0.5);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
