// Input tests — run with: node test/input.test.mjs
// DOM-free: fake event targets, a fake gamepad and an injectable clock.

import assert from 'node:assert/strict';
import { Input, applyRadialDeadzone } from '../js/core/input.js';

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

function assertApprox(actual, expected, eps, msg) {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${msg || 'approx'}: expected ~${expected}, got ${actual}`,
  );
}

// ---- fakes ----------------------------------------------------------------

function makeFakeTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const set = listeners.get(type);
      if (set) set.delete(fn);
    },
    fire(type, event = {}) {
      const set = listeners.get(type);
      if (set) for (const fn of Array.from(set)) fn(event);
    },
  };
}

function makeKeyEvent(code, opts = {}) {
  return {
    code,
    repeat: !!opts.repeat,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
  };
}

function makeFakePad() {
  return {
    axes: [0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
  };
}

function makeFakeEl() {
  const listeners = new Map();
  const classes = new Set();
  return {
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const set = listeners.get(type);
      if (set) set.delete(fn);
    },
    fire(type, event = {}) {
      const set = listeners.get(type);
      if (set) for (const fn of Array.from(set)) fn(event);
    },
  };
}

// Deterministic input: no gamepad unless a test injects one.
function makeInput() {
  const input = new Input();
  input.gamepadSource = () => [];
  return input;
}

// ---- applyRadialDeadzone ---------------------------------------------------

console.log('\n== applyRadialDeadzone ==');

test('below deadzone snaps to zero', () => {
  assert.deepEqual(applyRadialDeadzone(0.1, 0), { x: 0, y: 0 });
  assert.deepEqual(applyRadialDeadzone(-0.1, 0), { x: 0, y: 0 });
  assert.deepEqual(applyRadialDeadzone(0, 0.14), { x: 0, y: 0 });
  assert.deepEqual(applyRadialDeadzone(0, 0), { x: 0, y: 0 });
});

test('full deflection stays at magnitude 1', () => {
  const r = applyRadialDeadzone(1, 0);
  assertApprox(r.x, 1, 1e-12, 'x');
  assertApprox(r.y, 0, 1e-12, 'y');
  const l = applyRadialDeadzone(-1, 0);
  assertApprox(l.x, -1, 1e-12, 'left x');
  const u = applyRadialDeadzone(0, 1);
  assertApprox(u.y, 1, 1e-12, 'up y');
  assertApprox(u.x, 0, 1e-12, 'up x');
});

test('mid deflection is rescaled: (0.5, 0) -> ~0.4118 on x', () => {
  const r = applyRadialDeadzone(0.5, 0);
  assertApprox(r.x, (0.5 - 0.15) / 0.85, 1e-12, 'scaled x');
  assertApprox(r.y, 0, 1e-12, 'y');
});

test('diagonal (0.7, 0.7) keeps direction, magnitude rescaled', () => {
  const mag = Math.hypot(0.7, 0.7); // ~0.9899
  const r = applyRadialDeadzone(0.7, 0.7);
  assertApprox(Math.hypot(r.x, r.y), (mag - 0.15) / 0.85, 1e-12, 'scaled magnitude');
  assertApprox(r.x, r.y, 1e-12, '45-degree direction');
  assertApprox(r.x / Math.hypot(r.x, r.y), 0.7 / mag, 1e-12, 'unit direction preserved');
  assert.ok(r.x > 0 && r.y > 0, 'sign preserved');
});

test('custom deadzone parameter respected', () => {
  assert.deepEqual(applyRadialDeadzone(0.3, 0, 0.5), { x: 0, y: 0 });
  const r = applyRadialDeadzone(0.75, 0, 0.5);
  assertApprox(r.x, (0.75 - 0.5) / 0.5, 1e-12, 'custom scaled x');
});

test('magnitude exactly at deadzone yields zero', () => {
  const r = applyRadialDeadzone(0.15, 0);
  assertApprox(r.x, 0, 1e-12, 'x');
  assertApprox(r.y, 0, 1e-12, 'y');
});

// ---- keyboard via fake target ----------------------------------------------

console.log('\n== keyboard ==');

test('key -> action map unchanged (incl KeyC: photo)', () => {
  const cases = [
    ['ArrowLeft', 'left'], ['KeyA', 'left'],
    ['ArrowRight', 'right'], ['KeyD', 'right'],
    ['ArrowUp', 'sprint'], ['KeyW', 'sprint'],
    ['ArrowDown', 'brake'], ['KeyS', 'brake'],
    ['Space', 'hop'],
    ['ShiftLeft', 'wheelie'], ['ShiftRight', 'wheelie'],
    ['KeyB', 'bell'],
    ['KeyC', 'photo'],
    ['KeyP', 'pause'], ['Escape', 'pause'],
    ['KeyM', 'mute'],
    ['Enter', 'confirm'],
  ];
  for (const [code, action] of cases) {
    const input = makeInput();
    const target = makeFakeTarget();
    input.attach(target);
    target.fire('keydown', makeKeyEvent(code));
    assert.ok(input.isHeld(action), `${code} should hold ${action}`);
    assert.ok(input.wasPressed(action), `${code} should press ${action}`);
    target.fire('keyup', makeKeyEvent(code));
    assert.ok(!input.isHeld(action), `${code} keyup should release ${action}`);
  }
});

test('preventDefault only for arrows and space', () => {
  const input = makeInput();
  const target = makeFakeTarget();
  input.attach(target);
  const arrow = makeKeyEvent('ArrowLeft');
  target.fire('keydown', arrow);
  assert.ok(arrow.defaultPrevented, 'arrow should preventDefault');
  const space = makeKeyEvent('Space');
  target.fire('keydown', space);
  assert.ok(space.defaultPrevented, 'space should preventDefault');
  const c = makeKeyEvent('KeyC');
  target.fire('keydown', c);
  assert.ok(!c.defaultPrevented, 'KeyC should not preventDefault');
});

test('unmapped key does nothing but still fires anyKeyCallback', () => {
  const input = makeInput();
  const target = makeFakeTarget();
  input.attach(target);
  let calls = 0;
  input.anyKeyCallback = () => calls++;
  target.fire('keydown', makeKeyEvent('KeyZ'));
  target.fire('keydown', makeKeyEvent('KeyC'));
  assert.equal(calls, 2);
  assert.ok(input.isHeld('photo'), 'KeyC still maps after unmapped key');
});

test('repeat keydown and keydown-while-held do not re-trigger the edge', () => {
  const input = makeInput();
  const target = makeFakeTarget();
  input.attach(target);
  target.fire('keydown', makeKeyEvent('Space'));
  assert.ok(input.wasPressed('hop'));
  input.endFrame();
  assert.ok(!input.wasPressed('hop'), 'edge cleared by endFrame');
  target.fire('keydown', makeKeyEvent('Space', { repeat: true }));
  assert.ok(!input.wasPressed('hop'), 'repeat must not re-trigger');
  assert.ok(input.isHeld('hop'), 'still held');
  target.fire('keydown', makeKeyEvent('Space'));
  assert.ok(!input.wasPressed('hop'), 'held key must not re-trigger');
  target.fire('keyup', makeKeyEvent('Space'));
  assert.ok(!input.isHeld('hop'));
});

test('keyup registers a release edge, cleared by endFrame', () => {
  const input = makeInput();
  const target = makeFakeTarget();
  input.attach(target);
  target.fire('keydown', makeKeyEvent('KeyB'));
  assert.ok(input.wasPressed('bell'));
  target.fire('keyup', makeKeyEvent('KeyB'));
  assert.ok(!input.isHeld('bell'));
  assert.ok(input.wasReleased('bell'));
  input.endFrame();
  assert.ok(!input.wasPressed('bell'));
  assert.ok(!input.wasReleased('bell'));
});

test('blur clears held keys', () => {
  const input = makeInput();
  const target = makeFakeTarget();
  input.attach(target);
  target.fire('keydown', makeKeyEvent('ArrowRight'));
  assert.ok(input.isHeld('right'));
  target.fire('blur');
  assert.ok(!input.isHeld('right'));
});

test('detach removes listeners', () => {
  const input = makeInput();
  const target = makeFakeTarget();
  input.attach(target);
  input.detach();
  target.fire('keydown', makeKeyEvent('Space'));
  assert.ok(!input.isHeld('hop'));
});

test('steerAxis is digital ±1 from held keys when no pad', () => {
  const input = makeInput();
  const target = makeFakeTarget();
  input.attach(target);
  assert.equal(input.steerAxis, 0);
  target.fire('keydown', makeKeyEvent('ArrowRight'));
  assert.equal(input.steerAxis, 1);
  target.fire('keyup', makeKeyEvent('ArrowRight'));
  target.fire('keydown', makeKeyEvent('KeyA'));
  assert.equal(input.steerAxis, -1);
  target.fire('keydown', makeKeyEvent('ArrowRight'));
  assert.equal(input.steerAxis, 0, 'left + right cancel out');
});

// ---- touch buttons ----------------------------------------------------------

console.log('\n== touch ==');

test('bindTouchButton holds, edges, classes and unbind', () => {
  const input = makeInput();
  const el = makeFakeEl();
  const unbind = input.bindTouchButton(el, 'hop');
  el.fire('pointerdown', { preventDefault() {} });
  assert.ok(input.isHeld('hop'));
  assert.ok(input.wasPressed('hop'));
  assert.ok(input.touchActive);
  assert.ok(el.classList.contains('pressed'));
  el.fire('pointerup', { preventDefault() {} });
  assert.ok(!input.isHeld('hop'));
  assert.ok(input.wasReleased('hop'));
  assert.ok(!el.classList.contains('pressed'));
  unbind();
  el.fire('pointerdown', { preventDefault() {} });
  assert.ok(!input.isHeld('hop'), 'unbound button must not register');
});

// ---- gamepad ----------------------------------------------------------------

console.log('\n== gamepad ==');

test('default gamepadSource is safe in node (no DOM)', () => {
  const input = new Input();
  const pads = input.gamepadSource();
  assert.ok(pads && typeof pads.length === 'number', 'should return an array-like');
  input.pollGamepad(); // must not throw without a pad
  assert.equal(input.padSteerX, 0);
});

test('first non-null pad wins; null entries skipped', () => {
  const input = makeInput();
  const pad = makeFakePad();
  pad.axes = [1, 0];
  input.gamepadSource = () => [null, undefined, pad];
  input.pollGamepad();
  assertApprox(input.padSteerX, 1, 1e-12, 'pad steer');
  input.gamepadSource = () => [null];
  input.pollGamepad();
  assert.equal(input.padSteerX, 0);
  input.gamepadSource = () => null;
  input.pollGamepad(); // must not throw
});

test('RT (button 7) -> sprint: held + one-frame press edge via endFrame', () => {
  const input = makeInput();
  const pad = makeFakePad();
  pad.axes = [0.5, 0]; // spec scenario: stick already deflected
  input.gamepadSource = () => [pad];
  pad.buttons[7].pressed = true;
  input.endFrame();
  assert.ok(input.isHeld('sprint'), 'sprint held');
  assert.ok(input.wasPressed('sprint'), 'sprint edge visible after endFrame');
  assertApprox(input.steerAxis, (0.5 - 0.15) / 0.85, 1e-12, 'analog steer ~0.41');
  input.endFrame();
  assert.ok(!input.wasPressed('sprint'), 'edge lasts exactly one frame');
  assert.ok(input.isHeld('sprint'), 'still held');
  pad.buttons[7].pressed = false;
  input.endFrame();
  assert.ok(!input.isHeld('sprint'), 'released');
  assert.ok(input.wasReleased('sprint'), 'release edge visible for one frame');
  input.endFrame();
  assert.ok(!input.wasReleased('sprint'), 'release edge cleared');
});

test('direct pollGamepad() calls also give one-frame edges', () => {
  const input = makeInput();
  const pad = makeFakePad();
  input.gamepadSource = () => [pad];
  pad.buttons[0].pressed = true; // A -> hop
  input.pollGamepad();
  assert.ok(input.isHeld('hop'));
  assert.ok(input.wasPressed('hop'));
  input.pollGamepad();
  assert.ok(!input.wasPressed('hop'), 'edge cleared on next poll');
  assert.ok(input.isHeld('hop'), 'still held');
});

test('all pad button mappings edge-detect correctly', () => {
  const cases = [[0, 'hop'], [1, 'bell'], [2, 'wheelie'], [6, 'brake'], [7, 'sprint'], [9, 'pause']];
  for (const [idx, action] of cases) {
    const input = makeInput();
    const pad = makeFakePad();
    input.gamepadSource = () => [pad];
    pad.buttons[idx].pressed = true;
    input.pollGamepad();
    assert.ok(input.isHeld(action), `button ${idx} should hold ${action}`);
    assert.ok(input.wasPressed(action), `button ${idx} should press ${action}`);
    input.pollGamepad();
    assert.ok(!input.wasPressed(action), `button ${idx} edge should clear`);
  }
});

test('d-pad 12/13/14/15 -> held up/down/left/right and digital steer', () => {
  const input = makeInput();
  const pad = makeFakePad();
  input.gamepadSource = () => [pad];
  pad.buttons[15].pressed = true; // d-pad right
  input.pollGamepad();
  assert.ok(input.isHeld('right'));
  assert.equal(input.steerAxis, 1, 'd-pad steers digitally when stick centered');
  pad.buttons[15].pressed = false;
  pad.buttons[14].pressed = true; // d-pad left
  input.pollGamepad();
  assert.ok(input.isHeld('left'));
  assert.ok(!input.isHeld('right'));
  assert.equal(input.steerAxis, -1);
  pad.buttons[14].pressed = false;
  pad.buttons[12].pressed = true;
  pad.buttons[13].pressed = true;
  input.pollGamepad();
  assert.ok(input.isHeld('up'));
  assert.ok(input.isHeld('down'));
});

test('missing buttons / axes are guarded', () => {
  const input = makeInput();
  input.gamepadSource = () => [{ axes: [0.5, 0] }]; // no buttons at all
  input.pollGamepad();
  assertApprox(input.padSteerX, (0.5 - 0.15) / 0.85, 1e-12, 'axes-only pad');
  input.gamepadSource = () => [{ axes: [0, 0], buttons: [null, { pressed: true }] }];
  input.pollGamepad();
  assert.ok(input.wasPressed('bell'), 'null button entries guarded, button 1 works');
  input.gamepadSource = () => [{}];
  input.pollGamepad(); // no axes, no buttons — must not throw
  assert.equal(input.padSteerX, 0);
});

test('analog stick: deadzone, rescale and sign', () => {
  const input = makeInput();
  const pad = makeFakePad();
  input.gamepadSource = () => [pad];
  pad.axes = [0.5, 0];
  input.pollGamepad();
  assertApprox(input.padSteerX, (0.5 - 0.15) / 0.85, 1e-12, 'rescaled x');
  assertApprox(input.steerAxis, (0.5 - 0.15) / 0.85, 1e-12, 'steerAxis follows stick');
  pad.axes = [0.1, 0];
  input.pollGamepad();
  assert.equal(input.padSteerX, 0, 'inside deadzone snaps to zero');
  assert.equal(input.steerAxis, 0);
  pad.axes = [-1, 0];
  input.pollGamepad();
  assertApprox(input.padSteerX, -1, 1e-12, 'full left');
  assert.equal(input.steerAxis, -1);
  pad.axes = [0, -0.5];
  input.pollGamepad();
  assert.equal(input.padSteerX, 0);
  assertApprox(input.padSteerY, -((0.5 - 0.15) / 0.85), 1e-12, 'y stored too');
});

test('steer blend: pad analog wins past 0.05, else keyboard digital', () => {
  const input = makeInput();
  const target = makeFakeTarget();
  input.attach(target);
  const pad = makeFakePad();
  input.gamepadSource = () => [pad];
  target.fire('keydown', makeKeyEvent('ArrowRight')); // keyboard steer +1
  pad.axes = [0.5, 0];
  input.pollGamepad();
  assertApprox(input.steerAxis, (0.5 - 0.15) / 0.85, 1e-12, 'pad wins over keys');
  pad.axes = [0.2, 0]; // rescaled ~0.0588 > 0.05
  input.pollGamepad();
  assertApprox(input.steerAxis, (0.2 - 0.15) / 0.85, 1e-12, 'pad still wins');
  pad.axes = [0.19, 0]; // rescaled ~0.047 < 0.05
  input.pollGamepad();
  assert.equal(input.steerAxis, 1, 'keyboard digital wins below 0.05');
  pad.axes = [0, 0];
  input.pollGamepad();
  assert.equal(input.steerAxis, 1, 'centered stick falls back to keys');
  target.fire('keyup', makeKeyEvent('ArrowRight'));
  assert.equal(input.steerAxis, 0);
});

test('keyboard keyup never clears a gamepad-held action', () => {
  const input = makeInput();
  const target = makeFakeTarget();
  input.attach(target);
  const pad = makeFakePad();
  input.gamepadSource = () => [pad];
  pad.buttons[7].pressed = true;
  input.pollGamepad();
  assert.ok(input.isHeld('sprint'), 'pad holds sprint');
  target.fire('keydown', makeKeyEvent('ArrowUp')); // keyboard also sprint
  target.fire('keyup', makeKeyEvent('ArrowUp'));   // keyboard releases
  assert.ok(input.isHeld('sprint'), 'pad-held sprint survives keyboard keyup');
  pad.buttons[7].pressed = false;
  input.pollGamepad();
  assert.ok(!input.isHeld('sprint'), 'released once both sources are up');
});

test('pad release never clears a keyboard-held action', () => {
  const input = makeInput();
  const pad = makeFakePad();
  input.gamepadSource = () => [pad];
  input.held.add('sprint'); // simulate keyboard-held via the keyboard set
  pad.buttons[7].pressed = true;
  input.pollGamepad();
  assert.ok(input.isHeld('sprint'));
  pad.buttons[7].pressed = false;
  input.pollGamepad();
  assert.ok(input.isHeld('sprint'), 'keyboard-held sprint survives pad release');
  assert.ok(input.wasReleased('sprint'), 'pad release edge still fires');
  input.held.delete('sprint');
  assert.ok(!input.isHeld('sprint'));
});

test('pad disconnect releases everything it held', () => {
  const input = makeInput();
  const pad = makeFakePad();
  pad.axes = [1, 0];
  pad.buttons[0].pressed = true;
  input.gamepadSource = () => [pad];
  input.pollGamepad();
  assert.ok(input.isHeld('hop'));
  assertApprox(input.padSteerX, 1, 1e-12, 'stick deflected');
  input.gamepadSource = () => [];
  input.pollGamepad();
  assert.ok(!input.isHeld('hop'), 'disconnect releases held actions');
  assert.ok(input.wasReleased('hop'), 'disconnect fires a release edge');
  assert.equal(input.padSteerX, 0, 'stick recenters on disconnect');
});

test('endFrame clears edges but keeps held state (both sources)', () => {
  const input = makeInput();
  const target = makeFakeTarget();
  input.attach(target);
  const pad = makeFakePad();
  input.gamepadSource = () => [pad];
  target.fire('keydown', makeKeyEvent('Space'));
  pad.buttons[0].pressed = true;
  input.endFrame();
  input.endFrame();
  assert.ok(!input.wasPressed('hop'), 'edges cleared after their frame');
  assert.ok(input.isHeld('hop'), 'held survives endFrame (keyboard + pad)');
  target.fire('keyup', makeKeyEvent('Space'));
  pad.buttons[0].pressed = false;
  input.endFrame();
  assert.ok(!input.isHeld('hop'));
});

test('steerAxis setter override: pad > keys > override', () => {
  const input = makeInput();
  input.steerAxis = 0.5;
  assert.equal(input.steerAxis, 0.5, 'override applies when nothing else active');
  input.steerAxis = -1;
  assert.equal(input.steerAxis, -1);
  const target = makeFakeTarget();
  input.attach(target);
  target.fire('keydown', makeKeyEvent('ArrowRight'));
  assert.equal(input.steerAxis, 1, 'held keys beat the override');
  target.fire('keyup', makeKeyEvent('ArrowRight'));
  assert.equal(input.steerAxis, -1, 'override returns after keyup');
  const pad = makeFakePad();
  pad.axes = [1, 0];
  input.gamepadSource = () => [pad];
  input.pollGamepad();
  assert.equal(input.steerAxis, 1, 'pad beats the override');
});

// ---- input buffering --------------------------------------------------------

console.log('\n== input buffering (wasPressedWithin) ==');

test('keyboard press is buffered ~0.1 s, query is pure', () => {
  let fakeT = 1000;
  const input = makeInput();
  input.now = () => fakeT;
  const target = makeFakeTarget();
  input.attach(target);
  target.fire('keydown', makeKeyEvent('Space'));
  assert.ok(input.wasPressedWithin('hop', 0.1), 'at t+0');
  fakeT = 1050;
  assert.ok(input.wasPressedWithin('hop', 0.1), 'at t+50ms');
  assert.ok(input.wasPressedWithin('hop', 0.1), 'pure: second query same result');
  fakeT = 1100;
  assert.ok(input.wasPressedWithin('hop', 0.1), 'boundary t+100ms inclusive');
  fakeT = 1101;
  assert.ok(!input.wasPressedWithin('hop', 0.1), 'outside the window');
  assert.ok(!input.wasPressedWithin('bell', 0.1), 'never pressed -> false');
});

test('gamepad press is buffered and survives edge clearance', () => {
  let fakeT = 5000;
  const input = makeInput();
  input.now = () => fakeT;
  const pad = makeFakePad();
  input.gamepadSource = () => [pad];
  pad.buttons[1].pressed = true; // B -> bell
  input.pollGamepad();
  assert.ok(input.wasPressed('bell'));
  assert.ok(input.wasPressedWithin('bell', 0.1));
  input.pollGamepad(); // edge cleared, button still down
  assert.ok(!input.wasPressed('bell'), 'edge gone after one frame');
  fakeT = 5050;
  assert.ok(input.wasPressedWithin('bell', 0.1), 'buffer still valid at t+50ms');
  fakeT = 5201;
  assert.ok(!input.wasPressedWithin('bell', 0.1), 'buffer expired at t+201ms');
});

test('wasPressed behavior unchanged by buffering', () => {
  let fakeT = 3000;
  const input = makeInput();
  input.now = () => fakeT;
  const target = makeFakeTarget();
  input.attach(target);
  target.fire('keydown', makeKeyEvent('KeyB'));
  assert.ok(input.wasPressed('bell'));
  input.endFrame();
  assert.ok(!input.wasPressed('bell'), 'edge cleared by endFrame as before');
  assert.ok(input.wasPressedWithin('bell', 0.1), 'buffer independent of edge set');
  fakeT = 3200;
  assert.ok(!input.wasPressedWithin('bell', 0.1));
});

test('touch press feeds the buffer too', () => {
  let fakeT = 1000;
  const input = makeInput();
  input.now = () => fakeT;
  const el = makeFakeEl();
  input.bindTouchButton(el, 'hop');
  el.fire('pointerdown', { preventDefault() {} });
  assert.ok(input.wasPressedWithin('hop', 0.1));
  fakeT = 1200;
  assert.ok(!input.wasPressedWithin('hop', 0.1));
});

test('default clock is performance.now() in node', () => {
  const input = new Input();
  assert.equal(typeof input.now(), 'number');
  const target = makeFakeTarget();
  input.attach(target);
  target.fire('keydown', makeKeyEvent('Space'));
  assert.ok(input.wasPressedWithin('hop', 10), 'fresh press within 10 s');
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
