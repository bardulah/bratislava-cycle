// World: builds the looping Bratislava track from districts, places static
// props/pickups/roadside sprites, and spawns + updates dynamic traffic.
// Pure logic — no DOM. Node-testable.

import { Rng } from '../core/rng.js';
import { clamp } from '../core/utils.js';
import {
  RoadBuilder, SEG_LEN, ROAD_WIDTH, DRAW_DISTANCE, UNITS_PER_M,
} from '../render/road.js';
import {
  DISTRICTS, TOTAL_LOOP_M, LANE_OFFSETS, districtIndexAt, districtLocalM,
  pickDynamic, pickPickup,
} from './districts.js';

export const TRACK_LENGTH = TOTAL_LOOP_M * UNITS_PER_M; // world units per loop

const CAR_COLORS = ['red', 'blue', 'white', 'silver', 'dark', 'yellow', 'green', 'orange'];
const PED_SPRITES = ['ped-tourist', 'ped-local', 'ped-woman', 'ped-kid'];

// Dynamic object archetypes: sprite, size (world units), speed range, hazard class
const DYNAMIC_DEFS = {
  car:        { sprites: () => CAR_COLORS.map((c) => `car-${c}`), w: 380, h: 280, speed: [350, 800],  hazard: 'vehicle', damage: 34, mass: 3 },
  tram:       { sprites: () => ['tram'],                                 w: 560, h: 820, speed: [500, 900],  hazard: 'vehicle', damage: 60, mass: 6 },
  scooter:    { sprites: () => ['scooter'],                              w: 160, h: 390, speed: [700, 1300], hazard: 'vehicle', damage: 12, mass: 1, weave: true },
  'ped-tourist': { sprites: () => ['ped-tourist'],                       w: 140, h: 350, speed: [0, 120],   hazard: 'person', damage: 15, mass: 1, startle: true },
  'ped-local':   { sprites: () => ['ped-local'],                         w: 140, h: 350, speed: [0, 160],   hazard: 'person', damage: 15, mass: 1, startle: true },
  'ped-woman':   { sprites: () => ['ped-woman'],                         w: 140, h: 350, speed: [0, 160],   hazard: 'person', damage: 15, mass: 1, startle: true },
  'ped-kid':     { sprites: () => ['ped-kid'],                           w: 110, h: 240, speed: [0, 200],   hazard: 'person', damage: 12, mass: 1, startle: true },
  jogger:     { sprites: () => ['jogger'],                               w: 140, h: 350, speed: [250, 450], hazard: 'person', damage: 15, mass: 1, startle: true },
  dog:        { sprites: () => ['dog'],                                  w: 120, h: 90,  speed: [120, 260], hazard: 'animal', damage: 8,  mass: 1, startle: true, low: true, wander: true },
  duck:       { sprites: () => ['duck'],                                 w: 90,  h: 65,  speed: [60, 140],  hazard: 'animal', damage: 5,  mass: 1, startle: true, low: true, wander: true },
};

// Static prop archetypes. sprite(rng) must use the seeded rng for daily fairness.
const STATIC_DEFS = {
  'pothole':     { decal: true,  w: 180, h: 50,  hazard: 'ground', damage: 8,  low: true },
  'manhole':     { decal: true,  w: 200, h: 50,  hazard: 'ground', damage: 6,  low: true, slippery: true },
  'rails':       { decal: true,  w: ROAD_WIDTH * 2, h: 80, hazard: 'ground', damage: 14, low: true, fullWidth: true },
  'car-parked':  { sprite: (rng) => `car-${rng.pick(CAR_COLORS)}`, w: 380, h: 280, hazard: 'vehicle', damage: 30, mass: 3 },
  'cone':        { sprite: () => 'cone',    w: 100, h: 150, hazard: 'ground', damage: 5,  low: true },
  'barrier':     { sprite: () => 'barrier', w: 420, h: 240, hazard: 'vehicle', damage: 20, mass: 2 },
  'ped-standing':{ sprite: (rng) => rng.pick(PED_SPRITES), w: 140, h: 350, hazard: 'person', damage: 15, mass: 1, startle: true },
  'duck-crossing': { sprite: () => 'duck',  w: 90,  h: 65,  hazard: 'animal', damage: 5,  low: true, startle: true },
  'dog-crossing':  { sprite: () => 'dog',   w: 120, h: 90,  hazard: 'animal', damage: 8,  low: true, startle: true },
};

let nextObjId = 1;

export class World {
  constructor(seed = Date.now()) {
    this.seed = seed >>> 0;
    this.rng = new Rng(this.seed);
    this.road = new RoadBuilder();
    this.segments = [];
    this.dynamics = [];
    this.spawnCursorZ = 0;
    this.lap = 0;
    this.build();
  }

  // ---------------------------------------------------------------- build

  build() {
    const road = this.road;
    const rng = this.rng;

    for (let d = 0; d < DISTRICTS.length; d++) {
      const district = DISTRICTS[d];
      const startIdx = road.length;
      district.geometry(road);
      // Pad (or trim) to exact length so district boundaries == distance markers
      while (road.length - startIdx < district.lengthM) road.addStraight(1);
      const endIdx = startIdx + district.lengthM;

      for (let i = startIdx; i < endIdx && i < road.length; i++) {
        const seg = road.segments[i];
        seg.district = d;
        seg.districtRef = district;
        seg.palette = district.palette;
        seg.surface = district.surface;
        seg.localM = i - startIdx;
      }

      this._placeLandmarks(district, startIdx);
      this._placeRoadside(district, startIdx, rng);
      this._placeStatics(district, startIdx, rng);
      this._placePickups(district, startIdx, rng);
    }

    this.segments = road.segments;
    this.trackLength = this.segments.length * SEG_LEN;
    // Safety: geometry must sum to TOTAL_LOOP_M
    if (Math.abs(this.trackLength - TRACK_LENGTH) > SEG_LEN) {
      console.warn(`Track length mismatch: ${this.trackLength} vs ${TRACK_LENGTH}`);
    }
  }

  _segIndexAt(z) {
    const wrapped = ((z % this.trackLength) + this.trackLength) % this.trackLength;
    return Math.floor(wrapped / SEG_LEN) % this.segments.length;
  }

  segmentAt(z) { return this.segments[this._segIndexAt(z)]; }

  districtAt(z) {
    const wrapped = ((z % this.trackLength) + this.trackLength) % this.trackLength;
    const m = wrapped / UNITS_PER_M;
    const di = districtIndexAt(m);
    return { district: DISTRICTS[di], index: di, localM: districtLocalM(m), loopM: m };
  }

  _placeLandmarks(district, startIdx) {
    for (const lm of district.landmarks || []) {
      const idx = startIdx + Math.min(lm.atM, district.lengthM - 1);
      const seg = this.road.segments[idx];
      if (seg) seg.sprites.push({ name: lm.sprite, offset: lm.offset, landmark: true });
    }
  }

  _placeRoadside(district, startIdx, rng) {
    for (const rule of district.roadside || []) {
      const from = rule.fromM ?? 0;
      const to = rule.toM ?? district.lengthM;
      if (rule.everyM) {
        let side = 1;
        for (let m = from; m < to; m += rule.everyM) {
          let offset = rule.offset;
          if (rule.side === 'alternate') { offset = rule.offset * side; side *= -1; }
          else if (rule.side === 'left') offset = -Math.abs(rule.offset);
          else offset = Math.abs(rule.offset);
          const idx = startIdx + m;
          const seg = this.road.segments[idx];
          if (seg) seg.sprites.push({ name: rule.sprite, offset: offset + rng.sign(60) });
        }
      } else if (rule.chance) {
        for (let m = from; m < to; m++) {
          if (rng.chance(rule.chance)) {
            const idx = startIdx + m;
            const seg = this.road.segments[idx];
            if (seg) {
              const side = rng.chance(0.5) ? 1 : -1;
              seg.sprites.push({ name: rule.sprite, offset: rule.offset * side + rng.sign(120) });
            }
          }
        }
      }
    }
  }

  _placeStatics(district, startIdx, rng) {
    for (const rule of district.statics || []) {
      const from = rule.fromM ?? 0;
      const to = rule.toM ?? district.lengthM;
      for (let m = from; m < to; m++) {
        if (!rng.chance(rule.chance)) continue;
        const idx = startIdx + m;
        const seg = this.road.segments[idx];
        if (!seg) continue;
        if (seg.props.length >= 2) continue; // cap hazards per segment

        const def = STATIC_DEFS[rule.type];
        if (!def) continue;
        let offset = 0;
        if (!def.fullWidth) {
          offset = rule.offsetMin !== undefined
            ? rng.range(rule.offsetMin, rule.offsetMax)
            : rng.pick(LANE_OFFSETS) + rng.sign(150);
          // Don't block all lanes: check existing props near this z
          if (this._laneBlockedNear(idx, offset, def.w)) continue;
        }
        seg.props.push({
          id: nextObjId++,
          type: rule.type,
          offset,
          sprite: def.sprite ? def.sprite(rng) : null,
          w: def.w, h: def.h,
          hazard: def.hazard,
          damage: def.damage,
          low: !!def.low,
          slippery: !!def.slippery,
          fullWidth: !!def.fullWidth,
          decal: !!def.decal,
          startle: !!def.startle,
          startleT: 0,
          baseOffset: offset,
        });
      }
    }
  }

  /** True if another hazard within ±8 m occupies a similar lateral band. */
  _laneBlockedNear(idx, offset, w) {
    for (let d = -8; d <= 8; d += 4) {
      const seg = this.road.segments[idx + d];
      if (!seg) continue;
      for (const p of seg.props) {
        if (p.hazard && Math.abs(p.offset - offset) < (p.w + w) * 0.6) return true;
      }
    }
    return false;
  }

  _placePickups(district, startIdx, rng) {
    const every = district.pickupEveryM || 100;
    for (let m = 20; m < district.lengthM - 20; m += every + rng.int(-20, 30)) {
      const kind = pickPickup(rng, district);
      const lane = rng.pick(LANE_OFFSETS);
      const count = rng.int(3, 5);
      for (let k = 0; k < count; k++) {
        const idx = startIdx + m + k * 4;
        const seg = this.road.segments[idx];
        if (!seg) continue;
        seg.props.push({
          id: nextObjId++,
          type: 'pickup',
          kind,
          offset: lane + rng.sign(120),
          w: 130, h: 130,
          collectedLap: -1,
          bobPhase: rng.range(0, Math.PI * 2),
        });
      }
    }
  }

  // ---------------------------------------------------------------- runtime

  /** Reset for a new run (same track layout, fresh state). */
  reset() {
    this.dynamics.length = 0;
    this.spawnCursorZ = 0;
    this.lap = 0;
    for (const seg of this.segments) {
      for (const p of seg.props) {
        if (p.type === 'pickup') p.collectedLap = -1;
        if (p.startleT) { p.startleT = 0; p.offset = p.baseOffset; }
      }
    }
  }

  /**
   * Spawn dynamic objects ahead of the camera and update existing ones.
   * @param {number} dt seconds
   * @param {number} cameraZ absolute camera z (grows unbounded)
   * @param {number} difficulty 0..1+ (rises with lap/distance)
   * @param {{onTramBell?:Function}} events
   */
  update(dt, cameraZ, difficulty, events = {}) {
    const horizonZ = cameraZ + DRAW_DISTANCE * SEG_LEN * 0.95;

    // --- spawn ahead ---
    let guard = 0;
    while (this.spawnCursorZ < horizonZ && guard++ < 40) {
      const z = this.spawnCursorZ;
      const { district } = this.districtAt(z);
      // base gap between spawns shrinks with difficulty
      const baseGap = clamp(90 - difficulty * 45, 30, 90);
      let gap = this.rng.range(baseGap * 0.6, baseGap * 1.6);
      // fairness floor from the director: never spawn closer than the
      // reaction-time gap at the player's current speed (doubled in the
      // post-crash grace zone). rng consumption is unchanged, so seeded
      // worlds stay deterministic.
      if (this.director && events.playerSpeed != null) {
        gap = Math.max(gap, this.director.nextSpawnGapM(events.playerSpeed, difficulty, z / UNITS_PER_M));
      }
      this.spawnCursorZ += gap * UNITS_PER_M;

      if (!this.rng.chance(clamp(0.55 + difficulty * 0.3, 0, 0.95))) continue;
      const type = pickDynamic(this.rng, district);
      const def = DYNAMIC_DEFS[type];
      if (!def) continue;

      let offset;
      if (def.hazard === 'vehicle') {
        offset = this.rng.pick(LANE_OFFSETS) + this.rng.sign(120);
        if (this._laneBlockedNear(this._segIndexAt(z), offset, def.w)) continue;
      } else {
        offset = this.rng.range(-ROAD_WIDTH * 0.95, ROAD_WIDTH * 0.95);
      }
      const sprite = this.rng.pick(def.sprites());
      const speed = this.rng.range(def.speed[0], def.speed[1]) * (1 + difficulty * 0.25);
      this.dynamics.push({
        id: nextObjId++,
        type, z, offset, baseOffset: offset,
        speed,
        sprite,
        w: def.w, h: def.h,
        hazard: def.hazard,
        damage: def.damage,
        mass: def.mass || 1,
        low: !!def.low,
        startle: !!def.startle,
        startleT: 0,
        weave: !!def.weave,
        wander: !!def.wander,
        phase: this.rng.range(0, Math.PI * 2),
        bellT: this.rng.range(2, 8),
        passed: false,
        nearMissed: false,
      });
    }

    // --- update existing ---
    const despawnZ = cameraZ - 2500;
    for (let i = this.dynamics.length - 1; i >= 0; i--) {
      const o = this.dynamics[i];
      o.z += o.speed * dt;
      if (o.weave) o.offset = o.baseOffset + Math.sin(o.z * 0.002 + o.phase) * 260;
      if (o.wander) o.offset = o.baseOffset + Math.sin(o.z * 0.0013 + o.phase) * 420;
      if (o.startleT > 0) {
        o.startleT -= dt;
        // jump toward the roadside while startled
        const dir = Math.sign(o.offset) || 1;
        o.offset += dir * 900 * dt;
      }
      if (o.type === 'tram') {
        o.bellT -= dt;
        if (o.bellT <= 0) {
          o.bellT = this.rng.range(4, 9);
          if (events.onTramBell && o.z - cameraZ < 60000 && o.z > cameraZ) events.onTramBell(o);
        }
      }
      if (o.z < despawnZ || o.z > cameraZ + DRAW_DISTANCE * SEG_LEN * 1.5) {
        this.dynamics.splice(i, 1);
      }
    }
  }

  /** Ring the bell: startle people/animals ahead within range. Returns count. */
  ringBell(playerZ, rangeM = 45) {
    const range = rangeM * UNITS_PER_M;
    let count = 0;
    const all = [];
    // dynamics
    for (const o of this.dynamics) {
      if (o.startle && o.z > playerZ && o.z - playerZ < range) { all.push(o); }
    }
    // static peds near player segment
    const idx = this._segIndexAt(playerZ);
    for (let d = 0; d < rangeM; d += 4) {
      const seg = this.segments[(idx + d) % this.segments.length];
      for (const p of seg.props) {
        if (p.startle && !p.startleT) all.push(p);
      }
    }
    for (const o of all) {
      o.startleT = 1.2;
      count++;
    }
    return count;
  }

  /** Mark pickups collected for the new lap. */
  setLap(lap) {
    if (lap !== this.lap) {
      this.lap = lap;
      for (const seg of this.segments) {
        for (const p of seg.props) {
          if (p.type === 'pickup') p.collectedLap = -1;
        }
      }
    }
  }

  /**
   * Iterate static props within ±rangeM meters of absolute z.
   * Callback receives (prop, dz) where dz = propZ - z in world units.
   * Handles track wrapping correctly.
   */
  forEachStaticNear(z, rangeM, cb) {
    const n = this.segments.length;
    const centerIdx = this._segIndexAt(z);
    const rangeSeg = Math.ceil(rangeM);
    for (let d = -rangeSeg; d <= rangeSeg; d++) {
      let diff = d;
      const idx = ((centerIdx + d) % n + n) % n;
      // signed segment difference accounting for wrap
      if (diff > n / 2) diff -= n;
      if (diff < -n / 2) diff += n;
      const seg = this.segments[idx];
      const segAbsZ = z + diff * SEG_LEN;
      for (const p of seg.props) {
        cb(p, segAbsZ - z, seg);
      }
    }
  }
}
