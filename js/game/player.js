// Player physics: speed, steering, hops, wheelies, boost, stamina, condition.
// Pure logic — no DOM. All distances in world units (200 = 1 m).

import { clamp, damp, lerp } from '../core/utils.js';
import { UNITS_PER_M, ROAD_WIDTH, PLAYER_Z, curveAt, yAt } from '../render/road.js';

export const BASE_MAX_SPEED = 2800;   // u/s ≈ 14 m/s ≈ 50 km/h (display)
const ACCEL = 950;
const BRAKE = 2600;
const COAST_DECEL = 280;
const GRAVITY = 2400;
const HOP_V = 720;

export class Player {
  constructor(bike) {
    this.bike = bike;
    this.reset();
  }

  reset() {
    this.cameraZ = 0;
    this.speed = 0;
    this.playerX = 0;          // road-width units: -1..1 = road edges
    if (!this.staminaMax) this.staminaMax = 100; // set externally by upgrades
    this.stamina = this.staminaMax;
    this.condition = 100;
    this.boost = 0;            // 0..100 meter
    this.boostingT = 0;        // seconds of boost remaining
    this.hopY = 0;             // world units above ground
    this.hopV = 0;
    this.airborne = false;
    this.wheelie = 0;          // smoothed 0..1
    this.lean = 0;             // smoothed visual lean -1..1
    this.pedalPhase = 0;
    this.crashT = 0;
    this.crashDir = 1;
    this.invulnT = 0;
    this.slivovicaT = 0;
    this.topSpeed = 0;
    this.distanceM = 0;
    this.offroad = false;
    this.sprinting = false;
    this.exhausted = false;    // locked out of sprint until stamina recovers
    this.grounded = true;
    this.lastGroundY = 0;
    this.wobblePhase = 0;
  }

  get playerZ() { return this.cameraZ + PLAYER_Z; }
  get speed01() { return clamp(this.speed / this.maxSpeed, 0, 1.4); }
  get kmh() { return this.speed / UNITS_PER_M * 3.6; }
  get maxSpeed() {
    let m = BASE_MAX_SPEED * this.bike.stats.topSpeed;
    if (this.boostingT > 0) m *= 1.38;
    if (this.slivovicaT > 0) m *= 1.12;
    if (this.wheelie > 0.5) m *= 1.04;
    return m;
  }

  /**
   * @param {number} dt
   * @param {object} input     { steer, sprint, brake, hopPressed, wheelieHeld }
   * @param {object} world     World instance
   * @param {object} weather   Weather instance
   * @param {object} events    callback bag: onHop, onLand, onBoost, onCrash(kind), onOffroad
   */
  update(dt, input, world, weather, events = {}) {
    const stats = this.bike.stats;
    const seg = world.segmentAt(this.playerZ);
    const district = world.districtAt(this.playerZ).district;
    const surface = seg.surface || 'asphalt';

    // ---- timers ----
    if (this.invulnT > 0) this.invulnT -= dt;
    if (this.crashT > 0) this.crashT -= dt;
    if (this.boostingT > 0) this.boostingT -= dt;
    if (this.slivovicaT > 0) this.slivovicaT -= dt;

    // ---- surface & weather factors ----
    const rain = weather.rainAmount;
    let surfaceMax = 1;
    let grip = stats.grip;
    if (surface === 'cobble') {
      surfaceMax = 0.93;
      if (rain > 0.3) grip *= 0.72; // wet cobbles are famously sketchy
    }
    grip *= 1 - rain * 0.30;
    if (this.wheelie > 0.5) grip *= 0.55;
    if (this.slivovicaT > 0) grip *= 0.6;

    // ---- gradient (castle hill climb!) ----
    const yHere = yAt(world.segments, ((this.playerZ % world.trackLength) + world.trackLength) % world.trackLength);
    const yAhead = yAt(world.segments, (((this.playerZ + 600) % world.trackLength) + world.trackLength) % world.trackLength);
    const grade = (yAhead - yHere) / 600; // rise over run
    const gradeForce = -grade * 3400;

    // ---- speed ----
    // Sprint needs stamina and is locked out while exhausted — no
    // stutter-tapping at zero stamina.
    this.sprinting = input.sprint && !this.exhausted && this.stamina > 0 && this.grounded && this.crashT <= 0;
    let targetMax = this.maxSpeed * surfaceMax;
    if (this.sprinting) targetMax *= 1.10;
    if (this.offroad) targetMax *= 0.55;

    if (input.brake) {
      const brakePower = BRAKE * (1 - rain * 0.35) * (surface === 'cobble' ? 0.85 : 1);
      this.speed = Math.max(0, this.speed - brakePower * dt);
    } else if (this.speed < targetMax) {
      let accel = ACCEL * stats.accel;
      if (this.boostingT > 0) accel *= 2.2;
      if (this.sprinting) accel *= 1.25;
      // power-stroke pulse: every pedal stroke delivers a surge of force
      if (this.grounded) accel *= 1 + 0.16 * Math.sin(this.pedalPhase * 2);
      this.speed = Math.min(targetMax, this.speed + accel * dt);
    } else {
      this.speed = Math.max(targetMax, this.speed - COAST_DECEL * dt);
    }
    this.speed += gradeForce * dt;
    this.speed = clamp(this.speed, 0, this.maxSpeed * 1.5);

    // ---- stamina: drains faster at speed, recovers faster when slow ----
    if (this.sprinting) {
      this.stamina -= (14 + clamp(this.speed01, 0, 1) * 14) * dt;
      if (this.stamina <= 0) {
        this.stamina = 0;
        this.exhausted = true;
        this.sprinting = false;
        if (events.onExhausted) events.onExhausted();
      }
    } else {
      const regen = 8 + (1 - clamp(this.speed01, 0, 1)) * 10;
      this.stamina = Math.min(this.staminaMax, this.stamina + regen * dt);
      if (this.exhausted && this.stamina >= this.staminaMax * 0.3) this.exhausted = false;
    }

    // ---- steering ----
    const speedSteerFactor = 1 - clamp(this.speed01, 0, 1) * 0.42;
    let steerRate = 3.1 * grip * speedSteerFactor;
    let steerInput = input.steer;
    if (this.slivovicaT > 0) {
      // drunk wobble
      this.wobblePhase += dt * 9;
      steerInput += Math.sin(this.wobblePhase) * 0.55;
    }
    this.playerX += steerInput * steerRate * dt;

    // centrifugal push on curves
    const wrappedZ = ((this.playerZ % world.trackLength) + world.trackLength) % world.trackLength;
    const curve = curveAt(world.segments, wrappedZ, world.trackLength);
    this.playerX -= curve * 0.055 * this.speed01 * this.speed01 * dt;

    // wind push (embankment gusts!)
    const windPush = weather.windForce * (district.windFactor ?? 0.5);
    if (windPush !== 0) {
      this.playerX += windPush * 0.16 * dt * (0.4 + this.speed01 * 0.6);
    }

    // off-road handling
    const absX = Math.abs(this.playerX);
    this.offroad = absX > 1.02;
    if (absX > 1.28) {
      this.playerX = Math.sign(this.playerX) * 1.28;
      this.speed *= Math.pow(0.4, dt);
      if (events.onOffroad) events.onOffroad();
    }

    // ---- hop ----
    if (input.hopPressed && this.grounded && this.crashT <= 0) {
      this.hopV = HOP_V * stats.hop;
      this.grounded = false;
      if (events.onHop) events.onHop();
    }
    if (!this.grounded) {
      this.hopV -= GRAVITY * dt;
      this.hopY += this.hopV * dt;
      if (this.hopY <= 0) {
        this.hopY = 0;
        this.hopV = 0;
        this.grounded = true;
        if (events.onLand) events.onLand();
      }
    }
    this.airborne = !this.grounded;

    // ---- wheelie ----
    const wantWheelie = input.wheelieHeld && this.grounded && this.speed01 > 0.25 && this.crashT <= 0;
    this.wheelie = damp(this.wheelie, wantWheelie ? 1 : 0, 8, dt);
    if (wantWheelie) {
      this.boost = Math.min(100, this.boost + 24 * stats.boost * dt);
      if (events.onWheelie) events.onWheelie(dt);
    }

    // ---- boost auto-trigger ----
    if (this.boost >= 100 && this.boostingT <= 0) {
      this.boost = 0;
      this.boostingT = 2.2;
      if (events.onBoost) events.onBoost();
    }

    // ---- integrate position ----
    this.cameraZ += this.speed * dt;
    this.distanceM = this.cameraZ / UNITS_PER_M;
    this.topSpeed = Math.max(this.topSpeed, this.kmh);

    // ---- visual state ----
    this.lean = damp(this.lean, clamp(steerInput, -1, 1) * (0.4 + this.speed01 * 0.6), 10, dt);
    this.pedalPhase += dt * (4 + this.speed01 * 14) * (this.sprinting ? 1.4 : 1) * (this.exhausted ? 0.75 : 1);
    if (this.crashT > 0) this.lean = damp(this.lean, this.crashDir, 6, dt);

    // lap tracking
    const lap = Math.floor(this.cameraZ / world.trackLength);
    world.setLap(lap);
  }

  /** Apply damage. Returns true if damage was applied (not invulnerable). */
  damage(amount, opts = {}) {
    if (this.invulnT > 0 || this.condition <= 0) return false;
    const dmg = amount / this.bike.stats.durability;
    this.condition = Math.max(0, this.condition - dmg);
    this.invulnT = opts.invuln ?? 1.0;
    if (opts.crash) {
      this.crashT = 0.55;
      this.crashDir = opts.dir || (Math.random() < 0.5 ? -1 : 1);
      this.speed *= 0.42;
    } else {
      this.speed *= opts.slowFactor ?? 0.85;
    }
    return true;
  }

  heal(n) { this.condition = Math.min(100, this.condition + n); }
  addStamina(n) {
    this.stamina = Math.min(this.staminaMax, this.stamina + n);
    if (this.exhausted && this.stamina >= this.staminaMax * 0.3) this.exhausted = false;
  }
  addBoost(n) { this.boost = Math.min(100, this.boost + n * this.bike.stats.boost); }
  drinkSlivovica() { this.slivovicaT = 4.5; this.addBoost(35); }

  get isDead() { return this.condition <= 0; }
}
