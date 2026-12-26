// Director tests — run with: node test/director.test.mjs
// Difficulty curve, spawn-gap fairness, grace zone, determinism. No DOM.

import assert from 'node:assert/strict';
import { Rng } from '../js/core/rng.js';
import { Director, clamp01, GRACE_ZONE_M, MIN_GAP_FLOOR_M } from '../js/game/director.js';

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

function approx(a, b, eps = 1e-9) {
  return Math.abs(a - b) <= eps;
}

console.log('\n== director: clamp01 ==');
test('clamp01 bounds', () => {
  assert.equal(clamp01(-1), 0);
  assert.equal(clamp01(0), 0);
  assert.equal(clamp01(0.5), 0.5);
  assert.equal(clamp01(1), 1);
  assert.equal(clamp01(3), 1);
});

console.log('\n== director: difficultyAt ==');
test('monotonic non-decreasing and within 0..1 over 0..6000 m step 50', () => {
  const dir = new Director(new Rng(1));
  let prev = 0;
  for (let d = 0; d <= 6000; d += 50) {
    const v = dir.difficultyAt(d);
    assert.ok(v >= prev, `difficulty dropped at ${d} m`);
    assert.ok(v >= 0 && v <= 1, `difficulty out of range at ${d} m: ${v}`);
    prev = v;
  }
});
test('difficultyAt(0) === 0', () => {
  const dir = new Director(new Rng(1));
  assert.equal(dir.difficultyAt(0), 0);
});
test('negative distance clamps to 0', () => {
  const dir = new Director(new Rng(1));
  assert.equal(dir.difficultyAt(-250), 0);
});
test('difficultyAt(1500) in 0.4..0.6', () => {
  const dir = new Director(new Rng(1));
  const v = dir.difficultyAt(1500);
  assert.ok(v >= 0.4 && v <= 0.6, `got ${v}`);
});
test('difficultyAt(4000) > 0.8', () => {
  const dir = new Director(new Rng(1));
  assert.ok(dir.difficultyAt(4000) > 0.8, `got ${dir.difficultyAt(4000)}`);
});
test('asymptote: difficultyAt(10000) in (0.98, 1]', () => {
  const dir = new Director(new Rng(1));
  const v = dir.difficultyAt(10000);
  assert.ok(v > 0.98 && v <= 1, `got ${v}`);
});

console.log('\n== director: minGapM ==');
test('floor 12 m at speed 0 and at low speed', () => {
  const dir = new Director(new Rng(1));
  assert.equal(dir.minGapM(0), MIN_GAP_FLOOR_M);
  assert.equal(dir.minGapM(400), MIN_GAP_FLOOR_M); // 400/200*0.9 = 1.8 -> floored
});
test('minGapM(2800) matches exact formula value 14 * 0.9 = 12.6 (above floor)', () => {
  const dir = new Director(new Rng(1));
  const v = dir.minGapM(2800);
  assert.ok(approx(v, 12.6), `got ${v}`);
  assert.ok(v > MIN_GAP_FLOOR_M);
});
test('scales linearly above the floor (double speed -> double gap)', () => {
  const dir = new Director(new Rng(1));
  assert.ok(approx(dir.minGapM(6000), 2 * dir.minGapM(3000)));
});
test('custom reactionSec scales the gap and still floors', () => {
  const dir = new Director(new Rng(1));
  assert.ok(approx(dir.minGapM(2800, 1.8), 25.2), `got ${dir.minGapM(2800, 1.8)}`);
  assert.equal(dir.minGapM(2800, 0.45), MIN_GAP_FLOOR_M); // 6.3 < 12 -> floor
});

console.log('\n== director: hazardBudget ==');
test('hazardBudget documented values', () => {
  const dir = new Director(new Rng(1));
  // Formula as specified: Math.round(0.6 + 1.6 * clamp01(d)).
  // round(0.6) = 1 at d=0, round(1.4) = 1 at d=0.5, round(2.2) = 2 at d=1.
  // Note: the task text listed 2 at d=0.5, but the specified formula
  // yields round(1.4) = 1 — the formula is implemented exactly as specified.
  assert.equal(dir.hazardBudget(0), 1);
  assert.equal(dir.hazardBudget(0.5), 1);
  assert.equal(dir.hazardBudget(1), 2);
});
test('hazardBudget clamps out-of-range difficulty and is monotonic', () => {
  const dir = new Director(new Rng(1));
  assert.equal(dir.hazardBudget(-1), 1);
  assert.equal(dir.hazardBudget(2), 2);
  let prev = 0;
  for (let d = 0; d <= 1.0001; d += 0.05) {
    const v = dir.hazardBudget(d);
    assert.ok(v >= prev, `budget dropped at d=${d}`);
    prev = v;
  }
});

console.log('\n== director: grace zone ==');
test('no crash registered -> never in grace zone', () => {
  const dir = new Director(new Rng(1));
  assert.equal(dir.inGraceZone(1050), false);
  assert.equal(dir.graceZoneRemaining(1100), 0);
});
test('registerCrash(1000) opens the interval (1000, 1150]', () => {
  const dir = new Director(new Rng(1));
  dir.registerCrash(1000);
  assert.equal(dir.inGraceZone(999), false);
  assert.equal(dir.inGraceZone(1000), false); // lower bound exclusive
  assert.equal(dir.inGraceZone(1050), true);
  assert.equal(dir.inGraceZone(1150), true);  // upper bound inclusive
  assert.equal(dir.inGraceZone(1151), false);
});
test('graceZoneRemaining counts down to 0', () => {
  const dir = new Director(new Rng(1));
  dir.registerCrash(1000);
  assert.equal(dir.graceZoneRemaining(1100), 50);
  assert.equal(dir.graceZoneRemaining(1050), 100);
  assert.equal(dir.graceZoneRemaining(1150), 0); // zone end: 0 m left
  assert.equal(dir.graceZoneRemaining(1151), 0); // outside
  assert.equal(dir.graceZoneRemaining(999), 0);  // outside
});
test('a newer crash replaces the old grace zone', () => {
  const dir = new Director(new Rng(1));
  dir.registerCrash(1000);
  dir.registerCrash(5000);
  assert.equal(dir.inGraceZone(1050), false);
  assert.equal(dir.inGraceZone(5100), true);
  assert.equal(dir.graceZoneRemaining(5100), 50);
});
test('GRACE_ZONE_M export matches the zone length', () => {
  assert.equal(GRACE_ZONE_M, 150);
});

console.log('\n== director: nextSpawnGapM ==');
test('fairness floor sweep: gap >= minGapM(speed) * 0.999 always', () => {
  const speeds = [0, 400, 1400, 2800];
  const diffs = [0, 0.5, 1];
  for (const speed of speeds) {
    for (const diff of diffs) {
      const dir = new Director(new Rng(42));
      const floor = dir.minGapM(speed) * 0.999;
      for (let i = 0; i < 50; i++) {
        const gap = dir.nextSpawnGapM(speed, diff, 5000);
        assert.ok(gap >= floor, `speed ${speed} diff ${diff} iter ${i}: ${gap} < ${floor}`);
      }
    }
  }
});
test('grace zone sweep: gap >= 2 * minGapM(speed) * 0.999', () => {
  const speeds = [0, 400, 1400, 2800];
  const diffs = [0, 0.5, 1];
  for (const speed of speeds) {
    for (const diff of diffs) {
      const dir = new Director(new Rng(7));
      dir.registerCrash(1000);
      const floor2 = 2 * dir.minGapM(speed) * 0.999;
      for (let i = 0; i < 50; i++) {
        const gap = dir.nextSpawnGapM(speed, diff, 1050);
        assert.ok(gap >= floor2, `speed ${speed} diff ${diff} iter ${i}: ${gap} < ${floor2}`);
      }
      // zone end inclusive at 1150, outside again at 1151
      assert.ok(dir.nextSpawnGapM(speed, diff, 1150) >= floor2);
      assert.ok(dir.nextSpawnGapM(speed, diff, 1151) >= dir.minGapM(speed) * 0.999);
    }
  }
});
test('jitter stays within [0, 8) above the base gap outside grace', () => {
  const dir = new Director(new Rng(99));
  const speed = 2800;
  const base = dir.minGapM(speed) * 1.6; // difficulty 0 -> factor 1.6
  for (let i = 0; i < 50; i++) {
    const gap = dir.nextSpawnGapM(speed, 0, 0);
    assert.ok(gap >= base - 1e-9, `gap ${gap} below base ${base}`);
    assert.ok(gap <= base + 8 + 1e-9, `gap ${gap} above base+8 ${base + 8}`);
  }
});
test('higher difficulty tightens the average gap', () => {
  const speed = 2800;
  const avg = (diff) => {
    const dir = new Director(new Rng(5));
    let sum = 0;
    const n = 200;
    for (let i = 0; i < n; i++) sum += dir.nextSpawnGapM(speed, diff, 0);
    return sum / n;
  };
  assert.ok(avg(1) < avg(0), `avg(1)=${avg(1)} not < avg(0)=${avg(0)}`);
});
test('accepts a stub rng with only range(a, b)', () => {
  const stub = { range: (a, b) => (a + b) / 2 }; // always mid: 4
  const dir = new Director(stub);
  const minGap = dir.minGapM(2800);
  const expected = minGap * (1.6 - 0.6 * 0.5) + 4;
  assert.ok(approx(dir.nextSpawnGapM(2800, 0.5, 0), expected));
});
test('same-seed directors produce identical gap sequences', () => {
  const a = new Director(new Rng(123));
  const b = new Director(new Rng(123));
  for (let i = 0; i < 20; i++) {
    const speed = 1000 + i * 100;
    const diff = (i % 5) / 4;
    const dist = 500 + i * 10;
    assert.equal(a.nextSpawnGapM(speed, diff, dist), b.nextSpawnGapM(speed, diff, dist));
  }
});
test('different seeds produce different sequences', () => {
  const a = new Director(new Rng(1));
  const b = new Director(new Rng(2));
  assert.notEqual(a.nextSpawnGapM(2800, 0.5, 0), b.nextSpawnGapM(2800, 0.5, 0));
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
