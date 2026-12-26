// Grind logic tests — run with: node test/grind.test.mjs

import assert from 'node:assert/strict';
import { GrindState, grindPoints, GRIND_MIN_SPEED01, GRIND_MAX_SEC, GRIND_POINTS_PER_SEC } from '../js/game/grind.js';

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

const GOOD = { onRails: true, wheelieHeld: true, speed01: 0.8, grounded: true };
const cond = (over) => ({ ...GOOD, ...over });

console.log('\n== grind ==');
test('does not start when any gate fails', () => {
  for (const bad of [
    cond({ onRails: false }),
    cond({ wheelieHeld: false }),
    cond({ speed01: GRIND_MIN_SPEED01 - 0.01 }),
    cond({ grounded: false }),
  ]) {
    const g = new GrindState();
    const r = g.update(1 / 60, bad);
    assert.equal(r.active, false);
    assert.equal(r.justStarted, false);
    assert.equal(r.elapsedDelta, 0);
  }
});
test('starts when all conditions pass', () => {
  const g = new GrindState();
  const r = g.update(1 / 60, GOOD);
  assert.equal(r.justStarted, true);
  assert.equal(r.active, true);
  assert.ok(r.elapsedDelta > 0, 'start frame should count grind time');
});
test('accumulates elapsedDelta while active', () => {
  const g = new GrindState();
  g.update(1 / 60, GOOD);
  const r = g.update(1 / 60, GOOD);
  assert.equal(r.active, true);
  assert.equal(r.justStarted, false);
  assert.ok(Math.abs(r.elapsedDelta - 1 / 60) < 1e-9);
  assert.ok(Math.abs(g.elapsed - 2 / 60) < 1e-9);
});
test('ends when wheelie is released', () => {
  const g = new GrindState();
  g.update(1 / 60, GOOD);
  const r = g.update(1 / 60, cond({ wheelieHeld: false }));
  assert.equal(r.justEnded, true);
  assert.equal(r.active, false);
});
test('ends when speed drops below the minimum', () => {
  const g = new GrindState();
  g.update(1 / 60, GOOD);
  const r = g.update(1 / 60, cond({ speed01: 0.1 }));
  assert.equal(r.justEnded, true);
  assert.equal(r.active, false);
});
test('ends when leaving the rails', () => {
  const g = new GrindState();
  g.update(1 / 60, GOOD);
  const r = g.update(1 / 60, cond({ onRails: false }));
  assert.equal(r.justEnded, true);
});
test('ends when airborne', () => {
  const g = new GrindState();
  g.update(1 / 60, GOOD);
  const r = g.update(1 / 60, cond({ grounded: false }));
  assert.equal(r.justEnded, true);
});
test('auto-ends at the max duration', () => {
  const g = new GrindState();
  let ended = false;
  for (let i = 0; i < 60 * 5; i++) {
    const r = g.update(1 / 60, GOOD);
    if (r.justEnded) { ended = true; break; }
  }
  assert.ok(ended, 'grind never auto-ended');
  assert.ok(g.elapsed <= GRIND_MAX_SEC + 1e-9, `elapsed ${g.elapsed}`);
  assert.ok(g.elapsed >= GRIND_MAX_SEC - 1 / 60, `elapsed ${g.elapsed}`);
});
test('re-entry works after an end', () => {
  const g = new GrindState();
  g.update(1 / 60, GOOD);
  g.update(1 / 60, cond({ onRails: false }));
  assert.equal(g.active, false);
  const r = g.update(1 / 60, GOOD);
  assert.equal(r.justStarted, true);
  assert.equal(r.active, true);
});
test('grindPoints formula', () => {
  assert.equal(grindPoints(2, 2), GRIND_POINTS_PER_SEC * 4);
  assert.equal(grindPoints(0.5), GRIND_POINTS_PER_SEC * 0.5);
  assert.equal(grindPoints(0), 0);
});
test('reset clears state', () => {
  const g = new GrindState();
  g.update(1 / 60, GOOD);
  g.reset();
  assert.equal(g.active, false);
  assert.equal(g.elapsed, 0);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
