// BAJK sky FX tests — run with: node test/skyfx.test.mjs
// Covers the additive weather visuals (lightning bolt, shooting stars,
// rainbow) and the rain-ripple particle. Pixel tests use node-canvas
// (devDependency); if it fails to load they skip with a note and the
// pure-logic tests still run.

import assert from 'node:assert/strict';
import {
  skyPalette, daylightFactor, Sky,
  drawLightningBolt, drawShootingStars, drawRainbow,
} from '../js/render/sky.js';
import { Particles } from '../js/render/particles.js';

let createCanvas = null;
try {
  ({ createCanvas } = await import('canvas'));
} catch (e) {
  console.log(`note: node-canvas unavailable (${e.message}) — pixel tests skipped`);
}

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

const W = 320;
const H = 180;
const HORIZON = 120;

/** Sum of every byte in the canvas — 0 means fully blank. */
function pixelSum(ctx) {
  const d = ctx.getImageData(0, 0, W, H).data;
  let sum = 0;
  for (let i = 0; i < d.length; i++) sum += d[i];
  return sum;
}

function freshCtx() {
  return createCanvas(W, H).getContext('2d');
}

// node-canvas missing -> canvas tests skip instead of failing
function noCanvas() {
  if (createCanvas) return false;
  console.log('  (skipped: node-canvas not available)');
  return true;
}

console.log('\n== existing behavior (regression guards) ==');

test('skyPalette / daylightFactor keep their current behavior', () => {
  assert.ok(daylightFactor(12) > 0.9);
  assert.ok(daylightFactor(0) < 0.2);
  assert.ok(skyPalette(12).top.startsWith('rgb'));
});

test('Sky class still draws a full frame', () => {
  if (noCanvas()) return;
  const ctx = freshCtx();
  const sky = new Sky();
  assert.doesNotThrow(() => {
    sky.draw(ctx, W, H, HORIZON, 21, 0, 0, 1.5, { rainAmount: 0.3, fogAmount: 0.2 });
  });
  assert.ok(pixelSum(ctx) > 0, 'sky frame should not be blank');
});

console.log('\n== drawLightningBolt ==');

test('draws pixels, deterministic per seed, intensity 0 is blank', () => {
  if (noCanvas()) return;
  const opts = { w: W, h: H, horizonY: HORIZON, seed: 42, intensity: 1 };

  const a = freshCtx();
  assert.doesNotThrow(() => drawLightningBolt(a, opts));
  const sumA = pixelSum(a);
  assert.ok(sumA > 0, 'bolt should change pixels');

  const b = freshCtx();
  drawLightningBolt(b, opts);
  assert.equal(pixelSum(b), sumA, 'same seed must give the same image');
  const da = a.getImageData(0, 0, W, H).data;
  const db = b.getImageData(0, 0, W, H).data;
  assert.ok(Buffer.from(da).equals(Buffer.from(db)), 'same seed must give identical pixels');

  const c = freshCtx();
  drawLightningBolt(c, { ...opts, seed: 7 });
  assert.notEqual(pixelSum(c), sumA, 'different seed should give a different bolt');

  const d = freshCtx();
  drawLightningBolt(d, { ...opts, intensity: 0 });
  assert.equal(pixelSum(d), 0, 'intensity 0 must draw nothing');
});

test('guards falsy ctx and missing opts', () => {
  assert.doesNotThrow(() => drawLightningBolt(null, { w: W, h: H, horizonY: HORIZON, seed: 1, intensity: 1 }));
  assert.doesNotThrow(() => drawLightningBolt(undefined, undefined));
});

console.log('\n== drawShootingStars ==');

test('a meteor appears within 60 s at night; night 0 draws nothing', () => {
  if (noCanvas()) return;
  const ctx = freshCtx();
  let sawMeteor = false;
  for (let i = 0; i <= 600 && !sawMeteor; i++) {
    ctx.clearRect(0, 0, W, H);
    drawShootingStars(ctx, { w: W, horizonY: HORIZON, time: i / 10, night: 1 });
    if (pixelSum(ctx) > 0) sawMeteor = true;
  }
  assert.ok(sawMeteor, 'expected at least one meteor frame within 60 s at night');

  const day = freshCtx();
  for (let i = 0; i <= 600; i++) {
    drawShootingStars(day, { w: W, horizonY: HORIZON, time: i / 10, night: 0 });
  }
  assert.equal(pixelSum(day), 0, 'night = 0 must draw nothing');
});

test('stateless: same time gives the same frame; guards falsy ctx', () => {
  if (noCanvas()) return;
  // find the first active frame, then redraw it on a fresh canvas
  const scan = freshCtx();
  let tActive = -1;
  for (let i = 0; i <= 600 && tActive < 0; i++) {
    scan.clearRect(0, 0, W, H);
    drawShootingStars(scan, { w: W, horizonY: HORIZON, time: i / 10, night: 1 });
    if (pixelSum(scan) > 0) tActive = i / 10;
  }
  assert.ok(tActive >= 0, 'no active meteor frame found');

  const opts = { w: W, horizonY: HORIZON, time: tActive, night: 1 };
  const a = freshCtx();
  drawShootingStars(a, opts);
  const b = freshCtx();
  drawShootingStars(b, opts);
  assert.ok(pixelSum(a) > 0);
  assert.equal(pixelSum(b), pixelSum(a), 'same time must give the same frame');

  assert.doesNotThrow(() => drawShootingStars(null, opts));
  assert.doesNotThrow(() => drawShootingStars(undefined, undefined));
});

console.log('\n== drawRainbow ==');

test('draws bands at alpha 0.5; alpha 0 and falsy ctx draw nothing', () => {
  if (noCanvas()) return;
  const a = freshCtx();
  assert.doesNotThrow(() => drawRainbow(a, { w: W, h: H, horizonY: HORIZON, alpha: 0.5 }));
  assert.ok(pixelSum(a) > 0, 'rainbow should draw pixels');

  const b = freshCtx();
  drawRainbow(b, { w: W, h: H, horizonY: HORIZON, alpha: 0 });
  assert.equal(pixelSum(b), 0, 'alpha 0 must draw nothing');

  assert.doesNotThrow(() => drawRainbow(null, { w: W, h: H, horizonY: HORIZON, alpha: 1 }));
});

console.log('\n== particles: ripple ==');

test('emitRipple spawns one ripple particle', () => {
  const ps = new Particles();
  ps.emitRipple(50, 50);
  assert.equal(ps.list.length, 1);
  const p = ps.list[0];
  assert.equal(p.type, 'ripple');
  assert.equal(p.life, 0.5);
  assert.equal(p.maxLife, 0.5);
});

test('ripple expands via grow and expires after its life', () => {
  const ps = new Particles();
  ps.emitRipple(50, 50);
  const p = ps.list[0];
  const s0 = p.size;
  for (let i = 0; i < 10; i++) ps.update(1 / 60);
  assert.ok(p.size > s0, 'grow should expand the ring');
  assert.equal(ps.list.length, 1, 'ripple still alive at 1/6 s');
  for (let i = 0; i < 30; i++) ps.update(1 / 60);
  assert.equal(ps.list.length, 0, 'ripple should be gone after 0.5 s');
});

test('ripple draws on node-canvas without throwing', () => {
  if (noCanvas()) return;
  const ps = new Particles();
  ps.emitRipple(50, 50);
  const ctx = freshCtx();
  for (let i = 0; i < 10; i++) ps.update(1 / 60);
  assert.doesNotThrow(() => ps.draw(ctx));
  assert.ok(pixelSum(ctx) > 0, 'ripple ring should be visible');
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
