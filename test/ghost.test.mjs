// Ghost recorder/player tests — run with: node test/ghost.test.mjs

import assert from 'node:assert/strict';
import {
  GHOST_VERSION,
  SAMPLE_HZ,
  GhostRecorder,
  GhostPlayer,
  ghostGapM
} from '../js/game/ghost.js';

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

test('recorder emits 10 samples per second', () => {
  const recorder = new GhostRecorder();
  for (let i = 0; i < 60; i++) {
    recorder.update(1 / 60, i * 0.25, 0, 0.5);
  }
  assert.equal(recorder.samples.length, 30);
  assert.equal(recorder.data.samples.length, 30);
  assert.equal(recorder.data.v, GHOST_VERSION);
  assert.equal(recorder.data.hz, SAMPLE_HZ);
});

test('recorder rounds all three sample values', () => {
  const recorder = new GhostRecorder();
  recorder.update(0.1, 12.34, 0.12356, 0.567);
  assert.deepEqual(recorder.samples, [12.3, 0.124, 0.57]);
});

test('recorder caps samples at 6000 numbers and ignores later updates', () => {
  const recorder = new GhostRecorder();
  recorder.update(1000, 1.23456, 0.12345, 0.456);
  assert.equal(recorder.samples.length, 6000);
  const snapshot = recorder.data.samples;
  recorder.update(1, 99, 1, 1);
  assert.deepEqual(recorder.samples, snapshot);
});

test('recorder data is a copy and reset clears state', () => {
  const recorder = new GhostRecorder();
  recorder.update(0.1, 4.56, 0.25, 0.75);
  const data = recorder.data;
  data.samples[0] = 999;
  assert.equal(recorder.samples[0], 4.6);
  recorder.reset();
  assert.equal(recorder.samples.length, 0);
  assert.equal(recorder.acc, 0);
});

test('player linearly interpolates midpoint values', () => {
  const player = new GhostPlayer({
    v: GHOST_VERSION,
    hz: SAMPLE_HZ,
    samples: [0, -1, 0, 10, 1, 1]
  });
  const sample = player.update(0.05);
  assert.ok(Math.abs(sample.z - 5) < 1e-9);
  assert.ok(Math.abs(sample.x) < 1e-9);
  assert.ok(Math.abs(sample.speed01 - 0.5) < 1e-9);
  assert.equal(sample.done, false);
});

test('player reports done at duration and clamps to the last sample', () => {
  const player = new GhostPlayer({
    v: GHOST_VERSION,
    samples: [0, 0, 0, 10, 0.5, 0.5, 20, 1, 1]
  });
  assert.equal(player.duration, 0.2);
  assert.equal(player.update(0.1).done, false);
  assert.equal(player.update(0.05).done, false);
  const end = player.update(0.05);
  assert.equal(end.done, true);
  assert.equal(end.z, 20);
  const after = player.update(10);
  assert.equal(after.done, true);
  assert.equal(after.z, 20);
  assert.equal(after.x, 1);
  player.reset();
  assert.equal(player.t, 0);
  assert.equal(player.update(0).z, 0);
  assert.equal(player.update(0).done, false);
});

test('player rejects invalid ghost data', () => {
  const validSamples = [0, 0, 0, 1, 1, 1];
  assert.throws(() => new GhostPlayer(null), /bad ghost data/);
  assert.throws(() => new GhostPlayer({ v: 2, samples: validSamples }), /bad ghost data/);
  assert.throws(() => new GhostPlayer({ v: GHOST_VERSION, samples: [0, 0, 0] }), /bad ghost data/);
  assert.throws(() => new GhostPlayer({ v: GHOST_VERSION, samples: 'bad' }), /bad ghost data/);
  assert.throws(() => new GhostPlayer({ v: GHOST_VERSION, samples: [0, 0, 0, 1, 1, 1, 2] }), /bad ghost data/);
});

test('ghostGapM is positive when the ghost is ahead', () => {
  assert.equal(ghostGapM(100, 130), 30);
  assert.equal(ghostGapM(130, 100), -30);
  assert.equal(ghostGapM(100, 100), 0);
});

test('recorded synthetic ride roundtrips through player', () => {
  const dt = 1 / 60;
  const recorder = new GhostRecorder();
  let recorderZ = 0;
  for (let frame = 0; frame < 600; frame++) {
    const t = frame * dt;
    recorder.update(dt, recorderZ, Math.sin(t * 2), 0.5);
    recorderZ += 14 * dt;
  }

  const player = new GhostPlayer(recorder.data);
  let expectedZ = 0;
  for (let frame = 0; frame < 600; frame++) {
    const sample = player.update(dt);
    expectedZ += 14 * dt;
    assert.ok(
      Math.abs(sample.z - expectedZ) < 0.5,
      `frame ${frame}: player ${sample.z}, recorder ${expectedZ}`
    );
    if (sample.done) break;
  }
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
