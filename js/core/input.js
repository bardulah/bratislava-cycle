// Unified keyboard + touch + gamepad input. Tracks held keys and edge-triggered presses.
// DOM access happens only inside attach() — safe to import in node.

const KEY_MAP = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'sprint', KeyW: 'sprint',
  ArrowDown: 'brake', KeyS: 'brake',
  Space: 'hop',
  ShiftLeft: 'wheelie', ShiftRight: 'wheelie',
  KeyB: 'bell',
  KeyC: 'photo',
  KeyF: 'filter',
  KeyP: 'pause', Escape: 'pause',
  KeyM: 'mute',
  Enter: 'confirm',
};

// Gamepad (standard mapping): [buttonIndex, action] — edge-triggered presses.
const PAD_BUTTONS = [
  [0, 'hop'],     // A / cross
  [1, 'bell'],    // B / circle
  [2, 'wheelie'], // X / square
  [6, 'brake'],   // LT
  [7, 'sprint'],  // RT
  [9, 'pause'],   // start
];

// D-pad: [buttonIndex, held direction].
const PAD_DPAD = [
  [12, 'up'],
  [13, 'down'],
  [14, 'left'],
  [15, 'right'],
];

/**
 * Radial deadzone with rescaling: stick magnitudes below `deadzone` snap to
 * zero, the rest are rescaled so full deflection still reaches 1. Pure.
 */
export function applyRadialDeadzone(x, y, deadzone = 0.15) {
  const mag = Math.hypot(x, y);
  if (mag < deadzone) return { x: 0, y: 0 };
  const scaled = (mag - deadzone) / (1 - deadzone);
  return { x: (x / mag) * scaled, y: (y / mag) * scaled };
}

export class Input {
  constructor() {
    // Keyboard + touch state (public names kept for backwards compatibility).
    this.held = new Set();       // actions currently held
    this.pressed = new Set();    // actions pressed this frame (edge)
    this.released = new Set();   // actions released this frame (edge)
    // Gamepad state — separate sets so a keyup never clears a pad-held
    // action and a pad release never clears a key-held action.
    this.padHeld = new Set();
    this.padPressed = new Set();
    this.padReleased = new Set();
    this.padSteerX = 0;          // left-stick X after radial deadzone, -1..1
    this.padSteerY = 0;          // left-stick Y after radial deadzone, -1..1
    this.padDeadzone = 0.15;
    this.anyKeyCallback = null;
    this._detach = null;
    this.touchActive = false;
    this._padButtons = [];        // button pressed flags from the previous poll
    this._pressTimes = new Map(); // action -> ms timestamp of the last press edge
    this._steerOverride = null;   // external steerAxis writes (tests, replays)
    // Injectable clock and gamepad source — tests override both.
    this.now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    this.gamepadSource = () => (
      typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []
    );
  }

  attach(target = window) {
    const down = (e) => {
      const action = KEY_MAP[e.code];
      if (this.anyKeyCallback) this.anyKeyCallback(e);
      if (!action) return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.repeat) return;
      if (!this.held.has(action)) {
        this.pressed.add(action);
        this._pressTimes.set(action, this.now());
      }
      this.held.add(action);
    };
    const up = (e) => {
      const action = KEY_MAP[e.code];
      if (!action) return;
      this.held.delete(action);
      this.released.add(action);
    };
    const blur = () => { this.held.clear(); };
    target.addEventListener('keydown', down);
    target.addEventListener('keyup', up);
    target.addEventListener('blur', blur);
    this._detach = () => {
      target.removeEventListener('keydown', down);
      target.removeEventListener('keyup', up);
      target.removeEventListener('blur', blur);
    };
  }

  detach() { if (this._detach) this._detach(); }

  /** Bind a touch button: held while pressed. Returns an unbind function. */
  bindTouchButton(el, action) {
    const down = (e) => {
      e.preventDefault();
      this.touchActive = true;
      if (!this.held.has(action)) {
        this.pressed.add(action);
        this._pressTimes.set(action, this.now());
      }
      this.held.add(action);
      el.classList.add('pressed');
    };
    const up = (e) => {
      e.preventDefault();
      this.held.delete(action);
      this.released.add(action);
      el.classList.remove('pressed');
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('pointerleave', up);
    };
  }

  isHeld(action) { return this.held.has(action) || this.padHeld.has(action); }
  wasPressed(action) { return this.pressed.has(action) || this.padPressed.has(action); }
  wasReleased(action) { return this.released.has(action) || this.padReleased.has(action); }

  /**
   * Input buffering: true if `action` had a press edge within the last
   * `seconds` (keyboard, touch or gamepad). Pure query — does not consume.
   */
  wasPressedWithin(action, seconds) {
    return this.now() - (this._pressTimes.get(action) ?? -Infinity) <= seconds * 1000;
  }

  /**
   * Steer axis: -1 left … +1 right. Analog stick wins when deflected past
   * 0.05; otherwise held left/right (keyboard, touch or d-pad) give ±1;
   * otherwise any externally written override, else 0.
   */
  get steerAxis() {
    if (Math.abs(this.padSteerX) > 0.05) return this.padSteerX;
    const digital = (this.isHeld('right') ? 1 : 0) - (this.isHeld('left') ? 1 : 0);
    if (digital !== 0) return digital;
    return this._steerOverride ?? 0;
  }
  set steerAxis(v) { this._steerOverride = v; }

  /**
   * Sample the first connected gamepad: left stick -> padSteerX/Y (radial
   * deadzone), buttons -> edge-triggered actions, d-pad -> held directions.
   * Pad edges live for exactly one frame: they are cleared at the start of
   * the next poll, after one update() has seen them. Driven by endFrame().
   */
  pollGamepad() {
    this.padPressed.clear();
    this.padReleased.clear();

    let pad = null;
    const pads = this.gamepadSource ? this.gamepadSource() : null;
    if (pads) {
      for (let i = 0; i < pads.length; i++) {
        if (pads[i]) { pad = pads[i]; break; }
      }
    }

    const axes = (pad && pad.axes) || [];
    const buttons = (pad && pad.buttons) || [];
    const stick = applyRadialDeadzone(axes[0] || 0, axes[1] || 0, this.padDeadzone);
    this.padSteerX = stick.x;
    this.padSteerY = stick.y;

    const prev = this._padButtons;
    const cur = [];
    const heldNow = new Set();
    for (const list of [PAD_BUTTONS, PAD_DPAD]) {
      for (const [idx, action] of list) {
        const btn = buttons[idx];
        const isDown = !!(btn && btn.pressed);
        cur[idx] = isDown;
        if (isDown) heldNow.add(action);
        if (isDown && !prev[idx]) {
          this.padPressed.add(action);
          this._pressTimes.set(action, this.now());
        } else if (!isDown && prev[idx]) {
          this.padReleased.add(action);
        }
      }
    }
    // Reconcile held set; a disconnected pad releases everything it held.
    for (const action of Array.from(this.padHeld)) {
      if (!heldNow.has(action)) this.padHeld.delete(action);
    }
    for (const action of heldNow) this.padHeld.add(action);
    this._padButtons = cur;
  }

  /**
   * Clear edge-triggered sets and poll the gamepad. Call at end of each frame.
   * Pad edges sampled by pollGamepad() stay visible for the next update();
   * keyboard/touch edges are cleared here after the current update() saw them.
   */
  endFrame() {
    this.pollGamepad();
    this.pressed.clear();
    this.released.clear();
  }
}
