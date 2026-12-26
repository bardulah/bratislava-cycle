// Pseudo-3D road: segment-based projection (Outrun-style).
// Pure math + data — no DOM access, unit-testable in node.

import { easeIn, easeOut, easeInOut, lerp } from '../core/utils.js';

export const SEG_LEN = 200;          // world units per segment
export const UNITS_PER_M = 200;      // 200 world units = 1 meter (1 segment = 1 m)
export const RUMBLE_LEN = 3;         // segments per rumble strip
export const ROAD_WIDTH = 950;       // half-width of the road in world units (4.75 m)
export const LANES = 3;
export const CAMERA_HEIGHT = 320;    // cyclist eye height (1.6 m)
export const FOV = 100;              // degrees
export const CAMERA_DEPTH = 1 / Math.tan((FOV / 2) * Math.PI / 180);
export const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH; // player distance ahead of camera
export const DRAW_DISTANCE = 300;    // segments drawn ahead (300 m)
export const FOG_DENSITY = 5;        // exponential fog strength modifier

export function makeSegment(index) {
  return {
    index,
    p1: { world: { x: 0, y: 0, z: index * SEG_LEN }, camera: { x: 0, y: 0, z: 0 }, screen: { x: 0, y: 0, w: 0, scale: 0 } },
    p2: { world: { x: 0, y: 0, z: (index + 1) * SEG_LEN }, camera: { x: 0, y: 0, z: 0 }, screen: { x: 0, y: 0, w: 0, scale: 0 } },
    curve: 0,
    sprites: [],   // { name, offset } offset in world units from center (can exceed roadWidth)
    props: [],     // gameplay objects: { type, offset, ... } managed by world.js
    color: null,   // district palette override
    clip: 0,       // max screen y drawn so far (for sprite clipping)
  };
}

/**
 * Project a world point into camera + screen space.
 * Mutates and returns p.
 */
export function project(p, cameraX, cameraY, cameraZ, width, height, roadWidth = ROAD_WIDTH) {
  p.camera.x = (p.world.x || 0) - cameraX;
  p.camera.y = (p.world.y || 0) - cameraY;
  p.camera.z = (p.world.z || 0) - cameraZ;
  // Avoid division by zero / behind-camera blowups
  const z = Math.max(p.camera.z, 10);
  p.screen.scale = CAMERA_DEPTH / z;
  p.screen.x = Math.round(width / 2 + p.screen.scale * p.camera.x * width / 2);
  p.screen.y = Math.round(height / 2 - p.screen.scale * p.camera.y * height / 2);
  p.screen.w = Math.round(p.screen.scale * roadWidth * width / 2);
  return p;
}

/**
 * Road builder: accumulates segments from shape descriptors.
 * Colors are assigned later by the district palette (world.js).
 */
export class RoadBuilder {
  constructor() {
    this.segments = [];
  }

  get length() { return this.segments.length; }
  get trackLength() { return this.segments.length * SEG_LEN; }

  _addSegment(curve, y) {
    const n = this.segments.length;
    const seg = makeSegment(n);
    seg.curve = curve;
    seg.p1.world.y = this._lastY();
    seg.p2.world.y = y;
    seg.p1.world.z = n * SEG_LEN;
    seg.p2.world.z = (n + 1) * SEG_LEN;
    // cumulative curve for sky parallax handled at render time
    this.segments.push(seg);
  }

  _lastY() {
    return this.segments.length === 0 ? 0 : this.segments[this.segments.length - 1].p2.world.y;
  }

  /** Add straight or curved road. curve in world-x drift per segment. */
  addRoad(enter, hold, leave, curve, y) {
    const startY = this._lastY();
    const endY = startY + y * SEG_LEN;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) this._addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n++) this._addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) this._addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
  }

  addStraight(num) {
    num = num || 1;
    for (let n = 0; n < num; n++) this._addSegment(0, this._lastY());
  }

  addCurve(num, curve, height) {
    this.addRoad(num, num, num, curve, height || 0);
  }

  addHill(num, height) {
    this.addRoad(num, num, num, 0, height || 0);
  }

  addLowRollingHills(num, height) {
    num = num || 1;
    height = height || 0;
    this.addRoad(num, num, num, 0, height / 2);
    this.addRoad(num, num, num, 0, -height);
    this.addRoad(num, num, num, 0, height);
    this.addRoad(num, num, num, 0, 0);
    this.addRoad(num, num, num, 0, height / 2);
    this.addRoad(num, num, num, 0, 0);
  }

  addSCurves() {
    this.addRoad(20, 40, 20, 2.5, 0);
    this.addRoad(20, 40, 20, -2.5, 0);
    this.addRoad(20, 40, 20, 3.5, 3);
    this.addRoad(20, 40, 20, -3.5, -3);
    this.addRoad(20, 40, 20, 2, -2);
    this.addRoad(20, 40, 20, -2, 2);
  }

  /** Find segment index for a given track position z (world units). */
  static indexAt(z, trackLength) {
    const n = Math.floor(z / SEG_LEN) % Math.floor(trackLength / SEG_LEN);
    return n < 0 ? n + Math.floor(trackLength / SEG_LEN) : n;
  }
}

/** Interpolated curve at position z (for player centrifugal force). */
export function curveAt(segments, z, trackLength) {
  const base = Math.floor(z / SEG_LEN) % segments.length;
  const idx = base < 0 ? base + segments.length : base;
  const seg = segments[idx];
  const percent = (z % SEG_LEN) / SEG_LEN;
  const next = segments[(idx + 1) % segments.length];
  return lerp(seg.curve, next.curve, percent);
}

/** Interpolated hill y at position z. */
export function yAt(segments, z) {
  const base = Math.floor(z / SEG_LEN) % segments.length;
  const idx = base < 0 ? base + segments.length : base;
  const seg = segments[idx];
  const percent = (z % SEG_LEN) / SEG_LEN;
  const next = segments[(idx + 1) % segments.length];
  return lerp(seg.p1.world.y, next.p1.world.y, percent);
}
