// BAJK photo-fx tests — run with: node test/photofx.test.mjs
// Covers the photo-mode filters (pixel math on node-canvas) and the filter
// cycling logic. If node-canvas fails to load, pixel tests skip with a note
// and the pure-logic tests still run.

import assert from 'node:assert/strict';
import { FILTERS, getFilter, nextFilterId, applyFilter } from '../js/render/photo-fx.js';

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

// node-canvas missing -> canvas tests skip instead of failing
function noCanvas() {
  if (createCanvas) return false;
  console.log('  (skipped: node-canvas not available)');
  return true;
}

// 8x8 canvas with known opaque pixels, one color per quadrant:
// pure red, mid-gray 100 (deliberately off 128 so the noir contrast
// boost is observable), white, black.
function buildSource() {
  const c = createCanvas(8, 8);
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgb(255,0,0)';
  ctx.fillRect(0, 0, 4, 4);
  ctx.fillStyle = 'rgb(100,100,100)';
  ctx.fillRect(4, 0, 4, 4);
  ctx.fillStyle = 'rgb(255,255,255)';
  ctx.fillRect(0, 4, 4, 4);
  ctx.fillStyle = 'rgb(0,0,0)';
  ctx.fillRect(4, 4, 4, 4);
  return c;
}

// sample points inside each quadrant of the 8x8 source
const RED = [1, 1];
const GRAY = [6, 1];
const WHITE = [1, 6];
const BLACK = [6, 6];

function pixelAt(canvas, x, y) {
  const d = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
  return [d[0], d[1], d[2], d[3]];
}

function samePixels(a, b) {
  const da = a.getContext('2d').getImageData(0, 0, a.width, a.height).data;
  const db = b.getContext('2d').getImageData(0, 0, b.width, b.height).data;
  return Buffer.from(da).equals(Buffer.from(db));
}

console.log('\n== FILTERS / getFilter / nextFilterId ==');

test('FILTERS matches the spec (ids and names, in order)', () => {
  assert.deepEqual(FILTERS.map((f) => f.id), ['none', 'noir', 'sepia', 'sunset', 'sk']);
  assert.deepEqual(FILTERS.map((f) => f.name), ['Original', 'Noir', 'Sepia', 'Sunset', 'Slovak']);
});

test('getFilter returns the filter for known ids, none-filter otherwise', () => {
  assert.equal(getFilter('noir').name, 'Noir');
  assert.equal(getFilter('sk'), FILTERS[4]);
  assert.equal(getFilter('bogus'), FILTERS[0]);
  assert.equal(getFilter(undefined), FILTERS[0]);
  assert.equal(getFilter('').id, 'none');
});

test('nextFilterId cycles through FILTERS and wraps sk -> none', () => {
  assert.equal(nextFilterId('none'), 'noir');
  assert.equal(nextFilterId('noir'), 'sepia');
  assert.equal(nextFilterId('sepia'), 'sunset');
  assert.equal(nextFilterId('sunset'), 'sk');
  assert.equal(nextFilterId('sk'), 'none');
  assert.equal(nextFilterId('bogus'), 'none', 'unknown id resets to the first filter');
});

console.log('\n== applyFilter: shape and safety ==');

test('returns a NEW canvas with the same dimensions', () => {
  if (noCanvas()) return;
  const src = buildSource();
  const out = applyFilter(src, 'none', createCanvas);
  assert.notEqual(out, src, 'must not return the source canvas');
  assert.equal(out.width, src.width);
  assert.equal(out.height, src.height);
});

test('never mutates the source canvas (all filters)', () => {
  if (noCanvas()) return;
  for (const f of FILTERS) {
    const src = buildSource();
    const before = Buffer.from(src.getContext('2d').getImageData(0, 0, 8, 8).data);
    applyFilter(src, f.id, createCanvas);
    const after = Buffer.from(src.getContext('2d').getImageData(0, 0, 8, 8).data);
    assert.ok(before.equals(after), `source mutated by filter '${f.id}'`);
  }
});

test('rejects a falsy source canvas', () => {
  if (noCanvas()) return;
  assert.throws(() => applyFilter(null, 'none', createCanvas), /sourceCanvas/);
  assert.throws(() => applyFilter(undefined, 'none', createCanvas), /sourceCanvas/);
});

console.log('\n== filter: none ==');

test('none copies pixels identically', () => {
  if (noCanvas()) return;
  const src = buildSource();
  const out = applyFilter(src, 'none', createCanvas);
  assert.ok(samePixels(out, src), 'none must be a plain copy');
});

test('unknown filter id behaves like none', () => {
  if (noCanvas()) return;
  const src = buildSource();
  assert.ok(samePixels(applyFilter(src, 'bogus', createCanvas), src));
  assert.ok(samePixels(applyFilter(src, undefined, createCanvas), src));
});

console.log('\n== filter: noir ==');

test('noir output is gray (r===g===b) with alpha preserved', () => {
  if (noCanvas()) return;
  const out = applyFilter(buildSource(), 'noir', createCanvas);
  for (const [x, y] of [RED, GRAY, WHITE, BLACK]) {
    const [r, g, b, a] = pixelAt(out, x, y);
    assert.equal(r, g, `r!==g at ${x},${y}`);
    assert.equal(g, b, `g!==b at ${x},${y}`);
    assert.equal(a, 255, 'alpha must be preserved');
  }
});

test('noir contrast boost moves mid-gray away from 128; extremes clamp', () => {
  if (noCanvas()) return;
  const out = applyFilter(buildSource(), 'noir', createCanvas);
  const v = pixelAt(out, ...GRAY)[0];
  assert.ok(v < 100, `gray 100 should darken away from 128, got ${v}`);
  assert.ok(Math.abs(v - 128) > Math.abs(100 - 128), 'contrast must increase distance from 128');
  assert.equal(pixelAt(out, ...WHITE)[0], 255, 'white stays clamped at 255');
  assert.equal(pixelAt(out, ...BLACK)[0], 0, 'black stays clamped at 0');
});

console.log('\n== filter: sepia ==');

test('sepia warms pixels: r >= g > b (strict r>g>b off the clamp ceiling)', () => {
  if (noCanvas()) return;
  const out = applyFilter(buildSource(), 'sepia', createCanvas);
  // pure white saturates both r and g (matrix row sums exceed 1), so the
  // strict ordering is asserted on the unclamped red and gray pixels
  const [wr, wg, wb] = pixelAt(out, ...WHITE);
  assert.equal(wr, 255);
  assert.equal(wg, 255);
  assert.ok(wb < wg && wb > 200, `white blue channel should drop but stay warm, got ${wb}`);
  for (const [x, y] of [RED, GRAY]) {
    const [r, g, b] = pixelAt(out, x, y);
    assert.ok(r > g && g > b, `expected r>g>b at ${x},${y}, got ${r},${g},${b}`);
  }
});

console.log('\n== filter: sunset ==');

test('sunset raises r, keeps g, lowers b for a mid-gray input', () => {
  if (noCanvas()) return;
  const out = applyFilter(buildSource(), 'sunset', createCanvas);
  const [r, g, b] = pixelAt(out, ...GRAY);
  assert.ok(r > 100, `r should increase, got ${r}`);
  assert.equal(g, 100, 'g must be unchanged');
  assert.ok(b < 100, `b should decrease, got ${b}`);
  const [wr, , wb] = pixelAt(out, ...WHITE);
  assert.equal(wr, 255, 'white r stays clamped at 255');
  assert.ok(wb < 255, 'white b should be pulled down');
});

console.log('\n== filter: sk ==');

test('sk leaves center pixels unchanged and draws a tricolor stripe bottom-left', () => {
  if (noCanvas()) return;
  // 8x8 is too small for a 6%-height stripe, so use a 200x100 gray canvas:
  // stripeW = 36, bandH = 2, stripe at x 2..37, y 92..97 (white/blue/red)
  const src = createCanvas(200, 100);
  const sctx = src.getContext('2d');
  sctx.fillStyle = 'rgb(100,100,100)';
  sctx.fillRect(0, 0, 200, 100);

  const out = applyFilter(src, 'sk', createCanvas);
  assert.notEqual(out, src);

  assert.deepEqual(pixelAt(out, 100, 50), [100, 100, 100, 255], 'center unchanged');
  assert.deepEqual(pixelAt(out, 10, 90), [100, 100, 100, 255], 'above stripe unchanged');
  assert.deepEqual(pixelAt(out, 50, 94), [100, 100, 100, 255], 'right of stripe unchanged');

  assert.deepEqual(pixelAt(out, 10, 92), [255, 255, 255, 255], 'top band white');
  assert.deepEqual(pixelAt(out, 10, 94), [11, 78, 162, 255], 'middle band blue (#0b4ea2)');
  assert.deepEqual(pixelAt(out, 10, 96), [238, 28, 37, 255], 'bottom band red (#ee1c25)');

  assert.deepEqual(pixelAt(src, 10, 92), [100, 100, 100, 255], 'source not mutated');
});

console.log('\n== canvas factory resolution ==');

test('throws a clear error when no factory and no document are available', () => {
  if (noCanvas()) return;
  const src = buildSource();
  assert.throws(() => applyFilter(src, 'none'), /canvas factory/);
});

test('falls back to globalThis.document when no factory is passed', () => {
  if (noCanvas()) return;
  const src = buildSource();
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  try {
    const out = applyFilter(src, 'none');
    assert.equal(out.width, 8);
    assert.equal(out.height, 8);
    assert.ok(samePixels(out, src));
  } finally {
    delete globalThis.document;
  }
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
