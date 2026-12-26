// Adaptive music intensity layering tests — run with: node test/intensity.test.mjs
// Covers the pure exports (smoothstep, layerGains) and node-safe AudioEngine
// behavior (no DOM / AudioContext available in node).

import assert from 'node:assert/strict';
import { AudioEngine, smoothstep, layerGains } from '../js/core/audio.js';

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

console.log('\n== smoothstep ==');

test('0 at edge0, 1 at edge1', () => {
  assert.equal(smoothstep(0, 1, 0), 0);
  assert.equal(smoothstep(0, 1, 1), 1);
  assert.equal(smoothstep(0.35, 0.55, 0.35), 0);
  assert.equal(smoothstep(0.35, 0.55, 0.55), 1);
});

test('0.5 at midpoint', () => {
  assert.equal(smoothstep(0, 1, 0.5), 0.5);
  assert.ok(Math.abs(smoothstep(0.35, 0.55, 0.45) - 0.5) < 1e-9);
});

test('clamped outside the edges', () => {
  assert.equal(smoothstep(0, 1, -3), 0);
  assert.equal(smoothstep(0, 1, 42), 1);
  assert.equal(smoothstep(0.6, 0.75, 0.1), 0);
  assert.equal(smoothstep(0.6, 0.75, 0.99), 1);
});

test('monotonic non-decreasing and within 0..1 across 0..1', () => {
  let prev = -Infinity;
  for (let i = 0; i <= 1.000001; i += 0.05) {
    const v = smoothstep(0.35, 0.55, i);
    assert.ok(v >= prev - 1e-12, `decreased at i=${i}`);
    assert.ok(v >= 0 && v <= 1, `out of range at i=${i}`);
    prev = v;
  }
});

test('degenerate edges (edge0 === edge1) do not throw', () => {
  assert.equal(smoothstep(0.5, 0.5, 0.4), 0);
  assert.equal(smoothstep(0.5, 0.5, 0.6), 1);
});

console.log('\n== layerGains ==');

test('layerGains(0) is all zeros', () => {
  assert.deepEqual(layerGains(0), { kick: 0, hat: 0, arp: 0 });
});

test('layerGains(1) is all ones', () => {
  assert.deepEqual(layerGains(1), { kick: 1, hat: 1, arp: 1 });
});

test('each layer monotonic non-decreasing for i = 0..1 step 0.05', () => {
  const keys = ['kick', 'hat', 'arp'];
  const prev = { kick: -Infinity, hat: -Infinity, arp: -Infinity };
  for (let i = 0; i <= 1.000001; i += 0.05) {
    const g = layerGains(i);
    for (const k of keys) {
      assert.ok(g[k] >= prev[k] - 1e-12, `${k} decreased at i=${i}`);
      assert.ok(g[k] >= 0 && g[k] <= 1, `${k} out of 0..1 at i=${i}`);
      prev[k] = g[k];
    }
  }
});

test('layerGains(0.3).kick === 0', () => {
  assert.equal(layerGains(0.3).kick, 0);
});

test('layerGains(0.5).kick is strictly between 0 and 1', () => {
  const k = layerGains(0.5).kick;
  assert.ok(k > 0 && k < 1, `expected 0 < kick < 1, got ${k}`);
});

test('layerGains(0.7).hat > 0', () => {
  assert.ok(layerGains(0.7).hat > 0);
});

test('layerGains(0.7).arp === 0', () => {
  assert.equal(layerGains(0.7).arp, 0);
});

test('layerGains(0.9).arp > 0', () => {
  assert.ok(layerGains(0.9).arp > 0);
});

test('out-of-range inputs are clamped', () => {
  assert.deepEqual(layerGains(-5), layerGains(0));
  assert.deepEqual(layerGains(99), layerGains(1));
});

test('layers fade in in order: kick, then hat, then arp', () => {
  for (let i = 0; i <= 1.000001; i += 0.05) {
    const g = layerGains(i);
    assert.ok(g.kick >= g.hat - 1e-12, `kick < hat at i=${i}`);
    assert.ok(g.hat >= g.arp - 1e-12, `hat < arp at i=${i}`);
  }
});

test('intensity 0 keeps every layer below the 0.01 trigger threshold', () => {
  const g = layerGains(0);
  assert.ok(g.kick <= 0.01 && g.hat <= 0.01 && g.arp <= 0.01);
});

console.log('\n== AudioEngine in node (no DOM) ==');

test('module imports without DOM globals', () => {
  assert.equal(typeof AudioEngine, 'function');
  assert.equal(typeof smoothstep, 'function');
  assert.equal(typeof layerGains, 'function');
});

test('constructor succeeds without a browser', () => {
  const a = new AudioEngine();
  assert.equal(a.intensity, 0);
  assert.equal(a.ctx, null);
  assert.equal(a.ready, false);
});

test('setIntensity(0.5) does not throw and stores the value', () => {
  const a = new AudioEngine();
  assert.doesNotThrow(() => a.setIntensity(0.5));
  assert.equal(a.intensity, 0.5);
});

test('setIntensity clamps to 0..1 and keeps _intensity in sync', () => {
  const a = new AudioEngine();
  a.setIntensity(2);
  assert.equal(a.intensity, 1);
  assert.equal(a._intensity, 1);
  a.setIntensity(-1);
  assert.equal(a.intensity, 0);
  assert.equal(a._intensity, 0);
  a.setIntensity(0.42);
  assert.equal(a.intensity, 0.42);
  assert.equal(a._intensity, 0.42);
});

test('init() is a safe no-op without window', () => {
  const a = new AudioEngine();
  assert.doesNotThrow(() => a.init());
  assert.equal(a.ready, false);
  assert.equal(a.ctx, null);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
