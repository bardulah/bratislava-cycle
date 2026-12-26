// BAJK test suite — run with: node test/smoke.test.mjs
// Covers pure logic + a headless full-game simulation (no DOM needed).

import assert from 'node:assert/strict';
import { clamp, lerp, hashString, dateKey, formatInt, weightedPick } from '../js/core/utils.js';
import { Rng, mulberry32 } from '../js/core/rng.js';
import { Store, DEFAULT_DATA } from '../js/core/storage.js';
import { RoadBuilder, SEG_LEN, UNITS_PER_M, ROAD_WIDTH, project, curveAt, yAt, CAMERA_DEPTH, PLAYER_Z } from '../js/render/road.js';
import { DISTRICTS, TOTAL_LOOP_M, districtIndexAt, districtLocalM, LANE_OFFSETS } from '../js/game/districts.js';
import { World, TRACK_LENGTH } from '../js/game/world.js';
import { Player, BASE_MAX_SPEED } from '../js/game/player.js';
import { Scoring, CHAIN_WINDOW } from '../js/game/scoring.js';
import { ACHIEVEMENTS, getAchievement } from '../js/game/achievements.js';
import { Upgrades } from '../js/game/upgrades.js';
import { Weather } from '../js/game/weather.js';
import { BIKES, getBike } from '../js/game/bikes.js';
import { Game } from '../js/game/state.js';
import { skyPalette, daylightFactor } from '../js/render/sky.js';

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

console.log('\n== utils ==');
test('clamp/lerp basics', () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-1, 0, 3), 0);
  assert.equal(lerp(0, 10, 0.5), 5);
});
test('hashString deterministic', () => {
  assert.equal(hashString('bajk'), hashString('bajk'));
  assert.notEqual(hashString('bajk'), hashString('bajk2'));
});
test('dateKey format', () => {
  assert.match(dateKey(new Date(2026, 0, 5)), /^2026-01-05$/);
});
test('formatInt thousands separator', () => {
  assert.equal(formatInt(1234567), '1 234 567');
});
test('weightedPick respects weights', () => {
  const rng = mulberry32(42);
  const counts = { a: 0, b: 0 };
  for (let i = 0; i < 1000; i++) counts[weightedPick(rng, [['a', 1], ['b', 3]])]++;
  assert.ok(counts.b > counts.a * 2, `expected b dominant: ${JSON.stringify(counts)}`);
});

console.log('\n== rng ==');
test('mulberry32 deterministic sequence', () => {
  const a = mulberry32(123), b = mulberry32(123);
  for (let i = 0; i < 10; i++) assert.equal(a(), b());
});
test('Rng ranges', () => {
  const r = new Rng(7);
  for (let i = 0; i < 100; i++) {
    const v = r.range(5, 10);
    assert.ok(v >= 5 && v < 10);
    const n = r.int(1, 6);
    assert.ok(Number.isInteger(n) && n >= 1 && n <= 6);
  }
});

console.log('\n== storage ==');
function memBackend() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
test('default data loads', () => {
  const s = new Store(memBackend());
  assert.equal(s.magnets, 0);
  assert.deepEqual(s.data.unlockedBikes, ['city']);
});
test('magnets add/spend', () => {
  const s = new Store(memBackend());
  s.addMagnets(100);
  assert.equal(s.magnets, 100);
  assert.ok(s.spendMagnets(60));
  assert.equal(s.magnets, 40);
  assert.ok(!s.spendMagnets(100));
});
test('recordRun updates stats, leaderboard, magnet bonus', () => {
  const s = new Store(memBackend());
  const rec = s.recordRun({ score: 1000, distance: 500, topSpeed: 30, district: 'Old Town', bestCombo: 4, nearMisses: 10, halusky: 3, magnets: 2, date: '2026-01-01', daily: false }, BIKES);
  assert.equal(rec.isBest, true);
  assert.equal(rec.magnetBonus, 4); // 1000/250
  assert.equal(s.magnets, 4);
  assert.equal(s.data.stats.rides, 1);
  assert.equal(s.leaderboard.length, 1);
  const rec2 = s.recordRun({ score: 500, distance: 100, topSpeed: 20, district: 'Old Town', bestCombo: 2, nearMisses: 1, halusky: 0, magnets: 0, date: '2026-01-01', daily: false }, BIKES);
  assert.equal(rec2.isBest, false);
  assert.equal(s.bestScore, 1000);
});
test('legend bike unlocks at 50 km lifetime', () => {
  const s = new Store(memBackend());
  s.recordRun({ score: 10, distance: 51000, topSpeed: 30, district: 'Devín', bestCombo: 1, nearMisses: 0, halusky: 0, magnets: 0, date: '2026-01-01', daily: false }, BIKES);
  assert.ok(s.isUnlocked('legend'));
});
test('daily best tracked per date', () => {
  const s = new Store(memBackend());
  s.recordRun({ score: 800, distance: 100, topSpeed: 20, district: 'X', bestCombo: 1, nearMisses: 0, halusky: 0, magnets: 0, date: '2026-02-02', daily: true }, BIKES);
  assert.equal(s.dailyBest('2026-02-02'), 800);
  s.recordRun({ score: 600, distance: 100, topSpeed: 20, district: 'X', bestCombo: 1, nearMisses: 0, halusky: 0, magnets: 0, date: '2026-02-02', daily: true }, BIKES);
  assert.equal(s.dailyBest('2026-02-02'), 800);
});
test('persistence round-trip', () => {
  const b = memBackend();
  const s1 = new Store(b);
  s1.addMagnets(42);
  s1.setSetting('master', 33);
  const s2 = new Store(b);
  assert.equal(s2.magnets, 42);
  assert.equal(s2.settings.master, 33);
});

console.log('\n== road ==');
test('project maps road edge sensibly', () => {
  const p = { world: { x: ROAD_WIDTH, y: 0, z: 5000 }, camera: {}, screen: {} };
  project(p, 0, 320, 0, 1600, 900);
  assert.ok(p.screen.scale > 0);
  assert.ok(p.screen.x > 800, 'right edge should project right of center');
  assert.ok(p.screen.w > 0);
});
test('curveAt / yAt interpolate', () => {
  const rb = new RoadBuilder();
  rb.addStraight(10);
  rb.addCurve(10, 4, 0);
  const segs = rb.segments;
  const c = curveAt(segs, 15 * SEG_LEN, rb.trackLength);
  assert.ok(c >= 0 && c <= 4.001);
  const rb2 = new RoadBuilder();
  rb2.addHill(10, 5);
  const y = yAt(rb2.segments, 5 * SEG_LEN);
  assert.ok(y > 0, 'hill should rise');
});
test('PLAYER_Z derived from camera', () => {
  assert.ok(Math.abs(PLAYER_Z - 320 * CAMERA_DEPTH) < 0.001);
});

console.log('\n== districts geometry ==');
test('every district builds exactly lengthM segments', () => {
  for (const d of DISTRICTS) {
    const rb = new RoadBuilder();
    d.geometry(rb);
    assert.equal(rb.length, d.lengthM, `${d.id}: built ${rb.length}, expected ${d.lengthM}`);
  }
});
test('total loop matches sum', () => {
  assert.equal(TOTAL_LOOP_M, DISTRICTS.reduce((s, d) => s + d.lengthM, 0));
  assert.equal(TOTAL_LOOP_M, 5600);
});
test('castle hill net elevation ~ 0', () => {
  const d = DISTRICTS.find((x) => x.id === 'castle-hill');
  const rb = new RoadBuilder();
  d.geometry(rb);
  const startY = rb.segments[0].p1.world.y;
  const endY = rb.segments[rb.length - 1].p2.world.y;
  assert.ok(Math.abs(endY - startY) < SEG_LEN, `net elevation ${endY - startY}`);
  // and it actually climbs mid-district
  const midY = rb.segments[Math.floor(rb.length / 2)].p1.world.y;
  assert.ok(midY - startY > 5000, `should climb >25m, got ${(midY - startY) / UNITS_PER_M}m`);
});
test('districtIndexAt boundaries', () => {
  assert.equal(districtIndexAt(0), 0);
  assert.equal(districtIndexAt(899), 0);
  assert.equal(districtIndexAt(900), 1);
  assert.equal(districtIndexAt(TOTAL_LOOP_M - 1), DISTRICTS.length - 1);
  assert.equal(districtIndexAt(TOTAL_LOOP_M), 0); // wraps
  assert.equal(districtLocalM(950), 50);
});

console.log('\n== world ==');
test('world builds full track with tagged segments', () => {
  const w = new World(12345);
  assert.equal(w.segments.length, TOTAL_LOOP_M);
  assert.equal(w.trackLength, TRACK_LENGTH);
  for (const seg of w.segments) {
    assert.ok(seg.districtRef, 'segment missing districtRef');
    assert.ok(seg.palette, 'segment missing palette');
  }
});
test('world is deterministic per seed', () => {
  const a = new World(999);
  const b = new World(999);
  const countProps = (w) => w.segments.reduce((s, seg) => s + seg.props.length + seg.sprites.length, 0);
  assert.equal(countProps(a), countProps(b));
  const c = new World(1000);
  assert.notEqual(countProps(a), countProps(c));
});
test('landmarks placed', () => {
  const w = new World(1);
  const names = new Set();
  for (const seg of w.segments) for (const sp of seg.sprites) names.add(sp.name);
  for (const lm of ['castle', 'ufo-bridge', 'cathedral', 'michaels-gate', 'blue-church', 'devin', 'panelak-a', 'cumil', 'slavin', 'kamzik']) {
    assert.ok(names.has(lm), `missing landmark ${lm}`);
  }
});
test('pickups placed across districts', () => {
  const w = new World(5);
  let pickups = 0;
  const kinds = new Set();
  for (const seg of w.segments) for (const p of seg.props) {
    if (p.type === 'pickup') { pickups++; kinds.add(p.kind); }
  }
  assert.ok(pickups > 100, `only ${pickups} pickups`);
  assert.ok(kinds.has('halusky') && kinds.has('magnet') && kinds.has('slivovica'));
});
test('hazards placed', () => {
  const w = new World(5);
  const types = new Set();
  for (const seg of w.segments) for (const p of seg.props) if (p.hazard) types.add(p.type);
  assert.ok(types.has('pothole'));
  assert.ok(types.has('rails'));
  assert.ok(types.size >= 5, `hazard variety: ${[...types]}`);
});
test('dynamics spawn ahead and despawn behind', () => {
  const w = new World(77);
  w.update(0.016, 0, 0.5, {});
  assert.ok(w.dynamics.length > 0, 'no dynamics spawned');
  const camZ = 100000;
  w.update(0.016, camZ, 0.5, {});
  for (const o of w.dynamics) {
    assert.ok(o.z > camZ - 3000, 'stale object not despawned');
  }
});
test('ringBell startles nearby people only', () => {
  const w = new World(3);
  w.update(0.016, 0, 0.5, {});
  // force a pedestrian and a car right ahead
  const ped = { id: 1, type: 'ped-local', z: 3000, offset: 0, baseOffset: 0, speed: 0, sprite: 'ped-local', w: 140, h: 350, hazard: 'person', damage: 15, mass: 1, startle: true, startleT: 0, phase: 0, bellT: 5, passed: false, nearMissed: false };
  const car = { id: 2, type: 'car', z: 3000, offset: 0, baseOffset: 0, speed: 0, sprite: 'car-red', w: 380, h: 280, hazard: 'vehicle', damage: 34, mass: 3, startle: false, startleT: 0, phase: 0, bellT: 5, passed: false, nearMissed: false };
  w.dynamics.push(ped, car);
  const n = w.ringBell(0, 45);
  assert.ok(n >= 1, 'pedestrian should be startled');
  assert.ok(ped.startleT > 0, 'ped startled');
  assert.equal(car.startleT, 0, 'car must not be startled');
});
test('forEachStaticNear handles wrap', () => {
  const w = new World(11);
  // place a marker prop on the last segment
  const lastIdx = w.segments.length - 1;
  w.segments[lastIdx].props.push({ id: 999, type: 'cone', offset: 0, w: 100, h: 150, hazard: 'ground', damage: 5, low: true, decal: false, sprite: 'cone' });
  // z just past the wrap point = near the last segment
  const z = w.trackLength + 100;
  let found = false;
  w.forEachStaticNear(z, 12, (p, dz) => {
    if (p.id === 999) {
      found = true;
      assert.ok(Math.abs(dz) < 12 * UNITS_PER_M + SEG_LEN, `dz ${dz} too large`);
    }
  });
  assert.ok(found, 'wrapped prop not found');
});
test('setLap resets pickups on lap change', () => {
  const w = new World(5);
  let pickup = null;
  for (const seg of w.segments) { const p = seg.props.find((x) => x.type === 'pickup'); if (p) { pickup = p; break; } }
  pickup.collectedLap = 0;
  w.setLap(0);
  assert.equal(pickup.collectedLap, 0);
  w.setLap(1);
  assert.equal(pickup.collectedLap, -1);
});

console.log('\n== player ==');
function stubWorld() {
  // Flat, obstacle-free straight — isolates physics from traffic RNG.
  // (The real world has potholes/peds that crash the rider and interrupt
  // sprint, which made stamina tests flaky.)
  const rb = new RoadBuilder();
  rb.addStraight(2000);
  const segs = rb.segments;
  for (const s of segs) { s.surface = 'asphalt'; s.districtRef = { windFactor: 0, id: 'test' }; }
  const trackLength = segs.length * SEG_LEN;
  const idx = (z) => Math.floor((((z % trackLength) + trackLength) % trackLength) / SEG_LEN) % segs.length;
  return {
    segments: segs,
    trackLength,
    segmentAt: (z) => segs[idx(z)],
    districtAt: () => ({ district: { windFactor: 0, id: 'test' }, index: 0, localM: 0, loopM: 0 }),
    setLap: () => {},
  };
}
function realWorld() { return new World(42); }
function stubWeather() {
  const w = new Weather(new Rng(1));
  w.timer = 9999; // keep clear
  return w;
}
const noEvents = {};
test('accelerates toward max speed', () => {
  const p = new Player(getBike('city'));
  const w = stubWorld();
  const weather = stubWeather();
  const input = { steer: 0, sprint: false, brake: false, hopPressed: false, wheelieHeld: false };
  for (let i = 0; i < 600; i++) p.update(1 / 60, input, w, weather, noEvents);
  assert.ok(p.speed > BASE_MAX_SPEED * 0.8, `speed ${p.speed}`);
  assert.ok(p.kmh > 35 && p.kmh < 60, `kmh ${p.kmh}`);
});
test('brake stops the bike', () => {
  const p = new Player(getBike('city'));
  const w = stubWorld();
  const weather = stubWeather();
  const input = { steer: 0, sprint: false, brake: false, hopPressed: false, wheelieHeld: false };
  for (let i = 0; i < 300; i++) p.update(1 / 60, input, w, weather, noEvents);
  const fast = p.speed;
  input.brake = true;
  for (let i = 0; i < 300; i++) p.update(1 / 60, input, w, weather, noEvents);
  assert.ok(p.speed < fast * 0.2, `brake ineffective: ${p.speed} vs ${fast}`);
});
test('steering moves laterally and clamps offroad', () => {
  const p = new Player(getBike('city'));
  const w = stubWorld();
  const weather = stubWeather();
  const input = { steer: 1, sprint: false, brake: false, hopPressed: false, wheelieHeld: false };
  for (let i = 0; i < 120; i++) p.update(1 / 60, input, w, weather, noEvents);
  assert.ok(p.playerX > 0.2, `playerX ${p.playerX}`);
  for (let i = 0; i < 600; i++) p.update(1 / 60, input, w, weather, noEvents);
  assert.ok(p.playerX <= 1.28, `clamp failed: ${p.playerX}`);
});
test('hop arc: leaves ground and lands', () => {
  const p = new Player(getBike('city'));
  const w = stubWorld();
  const weather = stubWeather();
  const input = { steer: 0, sprint: false, brake: false, hopPressed: false, wheelieHeld: false };
  for (let i = 0; i < 120; i++) p.update(1 / 60, input, w, weather, noEvents);
  input.hopPressed = true;
  p.update(1 / 60, input, w, weather, noEvents);
  input.hopPressed = false;
  assert.ok(!p.grounded, 'should be airborne');
  let maxY = 0;
  for (let i = 0; i < 120; i++) { p.update(1 / 60, input, w, weather, noEvents); maxY = Math.max(maxY, p.hopY); }
  assert.ok(maxY > 50, `hop too low: ${maxY}`);
  assert.ok(p.grounded, 'should have landed');
});
test('wheelie charges boost, boost auto-triggers', () => {
  const p = new Player(getBike('city'));
  const w = stubWorld();
  const weather = stubWeather();
  const input = { steer: 0, sprint: false, brake: false, hopPressed: false, wheelieHeld: true };
  let boosted = false;
  const events = { onBoost: () => { boosted = true; } };
  for (let i = 0; i < 60 * 8; i++) {
    p.update(1 / 60, input, w, weather, events);
    if (boosted) break;
  }
  assert.ok(boosted, 'boost never triggered');
  assert.ok(p.boostingT > 0);
});
test('sprint drains stamina, regen restores', () => {
  const p = new Player(getBike('city'));
  const w = stubWorld();
  const weather = stubWeather();
  const input = { steer: 0, sprint: true, brake: false, hopPressed: false, wheelieHeld: false };
  for (let i = 0; i < 60 * 3; i++) p.update(1 / 60, input, w, weather, noEvents);
  const low = p.stamina;
  assert.ok(low < 60, `stamina ${low}`);
  input.sprint = false;
  for (let i = 0; i < 60 * 3; i++) p.update(1 / 60, input, w, weather, noEvents);
  assert.ok(p.stamina > low, 'stamina did not regen');
});
test('exhaustion lockout prevents stutter-sprinting', () => {
  const p = new Player(getBike('city'));
  const w = stubWorld();
  const weather = stubWeather();
  const input = { steer: 0, sprint: true, brake: false, hopPressed: false, wheelieHeld: false };
  let exhaustedEvent = false;
  const events = { onExhausted: () => { exhaustedEvent = true; } };
  for (let i = 0; i < 60 * 20 && !p.exhausted; i++) p.update(1 / 60, input, w, weather, events);
  assert.ok(p.exhausted, 'should become exhausted');
  assert.ok(exhaustedEvent, 'onExhausted event fired');
  assert.equal(p.stamina, 0);
  assert.ok(!p.sprinting, 'sprint cuts out at exhaustion');
  // holding sprint while exhausted does nothing as stamina trickles up
  for (let i = 0; i < 60; i++) p.update(1 / 60, input, w, weather, events);
  assert.ok(!p.sprinting, 'no sprint while exhausted');
  assert.ok(p.stamina > 0 && p.stamina < 30, `recovering but locked out: ${p.stamina}`);
  // recovers once stamina passes the threshold
  input.sprint = false;
  for (let i = 0; i < 60 * 10 && p.exhausted; i++) p.update(1 / 60, input, w, weather, events);
  assert.ok(!p.exhausted, 'recovers after stamina threshold');
});
test('halušky can break exhaustion early', () => {
  const p = new Player(getBike('city'));
  p.exhausted = true;
  p.stamina = 10;
  p.addStamina(35);
  assert.ok(!p.exhausted, 'food clears exhaustion past threshold');
});
test('stamina drains faster at high speed', () => {
  const w = stubWorld();
  const weather = stubWeather();
  const input = { steer: 0, sprint: true, brake: false, hopPressed: false, wheelieHeld: false };
  const mk = (speed) => { const p = new Player(getBike('city')); p.speed = speed; return p; };
  const slow = mk(300), fast = mk(2600);
  for (let i = 0; i < 60; i++) {
    slow.update(1 / 60, input, w, weather, noEvents);
    fast.update(1 / 60, input, w, weather, noEvents);
  }
  const slowDrain = 100 - slow.stamina;
  const fastDrain = 100 - fast.stamina;
  assert.ok(fastDrain > slowDrain * 1.3, `fast ${fastDrain.toFixed(1)} vs slow ${slowDrain.toFixed(1)}`);
});
test('power-stroke pulse keeps top speed stable', () => {
  const p = new Player(getBike('city'));
  const w = stubWorld();
  const weather = stubWeather();
  const input = { steer: 0, sprint: false, brake: false, hopPressed: false, wheelieHeld: false };
  for (let i = 0; i < 60 * 10; i++) p.update(1 / 60, input, w, weather, noEvents);
  assert.ok(p.speed > BASE_MAX_SPEED * 0.8, `speed ${p.speed}`);
  assert.ok(p.speed <= p.maxSpeed * 1.01, 'pulse must not exceed max speed');
});
test('damage respects invulnerability and durability', () => {
  const p = new Player(getBike('city'));
  assert.ok(p.damage(30));
  assert.equal(p.condition, 70);
  assert.ok(!p.damage(30), 'invuln should block');
  p.invulnT = 0;
  const road = new Player(getBike('road'));
  road.damage(30);
  assert.ok(road.condition < 70, 'road bike should take more damage');
  p.condition = 1;
  p.invulnT = 0;
  p.damage(50);
  assert.ok(p.isDead);
});
test('castle hill slows the bike (gradient)', () => {
  const w = realWorld();
  const weather = stubWeather();
  // put the player at the start of castle-hill district
  const castleStartM = DISTRICTS.slice(0, 3).reduce((s, d) => s + d.lengthM, 0);
  const mk = () => {
    const p = new Player(getBike('city'));
    p.cameraZ = (castleStartM + 30) * UNITS_PER_M;
    p.speed = 2000;
    return p;
  };
  const input = { steer: 0, sprint: false, brake: false, hopPressed: false, wheelieHeld: false };
  const pHill = mk();
  for (let i = 0; i < 180; i++) pHill.update(1 / 60, input, w, weather, noEvents);
  const pFlat = new Player(getBike('city'));
  pFlat.cameraZ = 100 * UNITS_PER_M; // old town straight-ish
  pFlat.speed = 2000;
  for (let i = 0; i < 180; i++) pFlat.update(1 / 60, input, w, weather, noEvents);
  assert.ok(pHill.speed < pFlat.speed, `hill ${pHill.speed} should be < flat ${pFlat.speed}`);
});

console.log('\n== scoring ==');
test('combo multiplier progression and decay', () => {
  const s = new Scoring();
  assert.equal(s.multiplier, 1);
  s.nearMiss();
  s.nearMiss();
  assert.equal(s.multiplier, 2);
  for (let i = 0; i < 12; i++) s.nearMiss();
  assert.equal(s.multiplier, 8); // capped
  assert.equal(s.bestMultiplier, 8);
  s.update(3.1);
  assert.equal(s.multiplier, 1);
  assert.equal(s.combo, 0);
});
test('distance points accumulate with multiplier', () => {
  const s = new Scoring();
  s.addDistance(2800, 1, 1);
  const base = s.score;
  assert.ok(base > 0);
  s.multiplier = 4;
  s.addDistance(2800, 1, 1);
  assert.ok(Math.abs((s.score - base) - base * 4) < 0.001);
});
test('pickups tracked', () => {
  const s = new Scoring();
  s.pickup('halusky');
  s.pickup('magnet');
  s.pickup('slivovica');
  assert.equal(s.halusky, 1);
  assert.equal(s.magnets, 1);
  assert.equal(s.slivovica, 1);
  assert.ok(s.score > 0);
});

console.log('\n== weather ==');
test('day/night cycle progresses', () => {
  const w = new Weather(new Rng(1));
  const start = w.dayTime;
  for (let i = 0; i < 60 * 60; i++) w.update(1 / 60); // 60 s = 6 h
  assert.ok(w.dayTime !== start);
  assert.ok(w.dayTime >= 0 && w.dayTime < 24);
});
test('night multiplier applies', () => {
  const w = new Weather(new Rng(1));
  w.dayTime = 12;
  assert.equal(w.isNight, false);
  assert.equal(w.scoreMult, 1);
  w.dayTime = 23;
  assert.equal(w.isNight, true);
  assert.equal(w.scoreMult, 2);
});
test('weather transitions with seeded rng', () => {
  const w = new Weather(new Rng(99));
  w.timer = 0.01;
  const seen = new Set();
  for (let i = 0; i < 60 * 60 * 10; i++) {
    w.update(1 / 60);
    seen.add(w.type);
    w.timer = Math.min(w.timer, 0.5); // force frequent transitions
  }
  assert.ok(seen.size >= 3, `weather types seen: ${[...seen]}`);
});
test('rain reduces visibility grip via rainAmount', () => {
  const w = new Weather(new Rng(5));
  w.type = 'rain';
  w.intensity = 0.8;
  w.targetIntensity = 0.8;
  assert.ok(w.rainAmount > 0.7);
  w.type = 'clear';
  w.intensity = 0;
  assert.equal(w.rainAmount, 0);
});
test('skyPalette day vs night', () => {
  assert.ok(daylightFactor(12) > 0.9);
  assert.ok(daylightFactor(0) < 0.2);
  const pal = skyPalette(12);
  assert.ok(pal.top.startsWith('rgb'));
});

console.log('\n== bikes ==');
test('bike stats sane', () => {
  for (const b of BIKES) {
    assert.ok(b.stats.topSpeed > 0.5 && b.stats.topSpeed < 1.5);
    assert.ok(b.price >= 0);
  }
  assert.equal(getBike('nope').id, 'city');
});

console.log('\n== headless game simulation ==');
function makeStubs() {
  const audio = new Proxy({}, { get: () => () => {} });
  const input = {
    held: new Set(),
    pressed: new Set(),
    steerAxis: 0,
    _pressTimes: new Map(),
    _now: 0,
    isHeld(a) { return this.held.has(a); },
    wasPressed(a) { return this.pressed.has(a); },
    wasPressedWithin(a, s) {
      const t = this._pressTimes.get(a);
      return t !== undefined && (this._now - t) <= s * 1000;
    },
    press(a) { this.pressed.add(a); this._pressTimes.set(a, this._now); },
    endFrame() { this.pressed.clear(); this._now += 16.7; },
  };
  const renderer = { canvas: { width: 1280, height: 720 }, setQuality() {} };
  const store = new Store(memBackend());
  const callbacks = { onHud: () => {}, onToast: () => {}, onDistrict: () => {}, onStateChange: () => {}, onResults: () => {} };
  return { audio, input, renderer, store, callbacks };
}

test('game boots to menu and runs attract mode', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  assert.equal(game.state, 'menu');
  for (let i = 0; i < 120; i++) game.update(1 / 60);
  assert.ok(game.player.cameraZ > 0, 'demo camera should advance');
});

test('full run: ride 60 s, score accumulates, no exceptions', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  assert.equal(game.state, 'riding');
  // hold sprint, wiggle steering
  st.input.held.add('sprint');
  let hudCalls = 0;
  game.cb.onHud = () => hudCalls++;
  for (let i = 0; i < 60 * 60; i++) {
    st.input.steerAxis = Math.sin(i * 0.01) > 0 ? 1 : -1;
    if (i % 120 === 0) { st.input.pressed.add('hop'); }
    if (i % 300 === 0) { st.input.pressed.add('bell'); }
    game.update(1 / 60);
    st.input.endFrame();
    if (game.state === 'results') break;
  }
  assert.ok(game.player.distanceM > 200, `distance ${game.player.distanceM}`);
  assert.ok(game.scoring.score > 0, 'score should accumulate');
  assert.ok(hudCalls > 100, `hud calls ${hudCalls}`);
  assert.ok(game.player.topSpeed > 20, `top speed ${game.player.topSpeed}`);
});

test('run ends when condition hits zero', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  game.player.condition = 1;
  game.player.invulnT = 0;
  game.player.damage(50);
  assert.ok(game.player.isDead);
  game.update(1 / 60);
  assert.equal(game.state, 'dying');
  for (let i = 0; i < 60 * 3; i++) game.update(1 / 60);
  assert.equal(game.state, 'results');
  assert.ok(game.lastResult, 'results recorded');
  assert.ok(game.lastResult.run.score >= 0);
});

test('pause / resume flow', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  game.pause();
  assert.equal(game.state, 'paused');
  const z = game.player.cameraZ;
  game.update(1 / 60);
  assert.equal(game.player.cameraZ, z, 'paused game should not advance');
  game.resume();
  assert.equal(game.state, 'riding');
});

test('daily run uses date seed (deterministic world)', () => {
  const st1 = makeStubs();
  const g1 = new Game({ ...st1, sprites: new Map() });
  g1.startRun(true);
  const props1 = g1.world.segments.reduce((s, seg) => s + seg.props.length, 0);
  const st2 = makeStubs();
  const g2 = new Game({ ...st2, sprites: new Map() });
  g2.startRun(true);
  const props2 = g2.world.segments.reduce((s, seg) => s + seg.props.length, 0);
  assert.equal(props1, props2, 'daily worlds should be identical');
  assert.equal(g1.runDate, dateKey());
});

test('pickups can be collected in simulation', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  // teleport player onto a pickup
  const w = game.world;
  let target = null;
  for (let i = 0; i < w.segments.length && !target; i++) {
    const p = w.segments[i].props.find((x) => x.type === 'pickup');
    if (p) target = { segIdx: i, prop: p };
  }
  assert.ok(target, 'no pickup found');
  game.player.cameraZ = target.segIdx * SEG_LEN - PLAYER_Z + 100;
  game.player.playerX = target.prop.offset / ROAD_WIDTH;
  game.player.speed = 500;
  const before = game.scoring.score;
  for (let i = 0; i < 30; i++) game.update(1 / 60);
  const collected = game.scoring.halusky + game.scoring.magnets + game.scoring.slivovica;
  assert.ok(collected > 0 || game.scoring.score > before, 'pickup not collected');
});

test('near-miss detection triggers on close pass', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  const p = game.player;
  p.speed = 2500;
  // Clear the test corridor: random seeds can place static hazards right at
  // the crossing point, crashing the player below the near-miss speed gate.
  game.world.dynamics.length = 0;
  const startIdx = game.world._segIndexAt(p.playerZ);
  const n = game.world.segments.length;
  for (let d = -5; d < 40; d++) {
    const seg = game.world.segments[((startIdx + d) % n + n) % n];
    seg.props = seg.props.filter((pr) => pr.type === 'pickup');
  }
  // place a car just ahead, slightly offset
  game.world.dynamics.push({
    id: 999, type: 'car', z: p.playerZ + 300, offset: p.playerX * ROAD_WIDTH + 350,
    baseOffset: 350, speed: 0, sprite: 'car-red', w: 380, h: 280,
    hazard: 'vehicle', damage: 34, mass: 3, startle: false, startleT: 0,
    phase: 0, bellT: 99, passed: false, nearMissed: false, prevDz: 300,
  });
  const before = game.scoring.nearMisses;
  for (let i = 0; i < 60; i++) {
    p.cameraZ += p.speed * (1 / 60); // manual advance (skip player.update steering)
    game._collisions(1 / 60);
    if (game.scoring.nearMisses > before) break;
  }
  assert.ok(game.scoring.nearMisses > before, 'near miss not detected');
});

console.log('\n== trick chains ==');
test('chain increments and multiplier grows', () => {
  const s = new Scoring();
  s.trick('Manual!', 50, 1, 'Manual');
  assert.equal(s.chain, 1);
  assert.equal(s.chainMultiplier, 1);
  s.trick('Air!', 40, 1, 'Air');
  s.trick('Close Call!', 40, 1, 'Close Call');
  assert.equal(s.chain, 3);
  assert.ok(Math.abs(s.chainMultiplier - 1.5) < 0.001);
  assert.equal(s.bestChain, 3);
  assert.deepEqual(s.chainNames, ['Manual', 'Air', 'Close Call']);
});
test('chain multiplier caps at 2.5x', () => {
  const s = new Scoring();
  for (let i = 0; i < 10; i++) s.trick('T' + i, 10, 1, 'T' + i);
  assert.equal(s.chain, 10);
  assert.equal(s.chainMultiplier, 2.5);
});
test('chain decays after the window', () => {
  const s = new Scoring();
  s.trick('Manual!', 50, 1, 'Manual');
  s.trick('Air!', 40, 1, 'Air');
  assert.equal(s.chain, 2);
  s.update(CHAIN_WINDOW + 0.1);
  assert.equal(s.chain, 0);
  assert.equal(s.chainNames.length, 0);
  assert.equal(s.chainMultiplier, 1);
});
test('breakChain resets on crash', () => {
  const s = new Scoring();
  s.trick('Manual!', 50, 1, 'Manual');
  s.trick('Air!', 40, 1, 'Air');
  s.breakChain();
  assert.equal(s.chain, 0);
  assert.equal(s.chainFill, 0);
  assert.equal(s.bestChain, 2); // best is preserved
});
test('linked tricks score more than isolated ones', () => {
  const solo = new Scoring().trick('Air!', 100, 1, 'Air');
  const linked = new Scoring();
  linked.trick('Manual!', 10, 1, 'Manual');
  const second = linked.trick('Air!', 100, 1, 'Air');
  assert.ok(second > solo, `linked ${second} vs solo ${solo}`);
});
test('chainFill drains over the window', () => {
  const s = new Scoring();
  s.trick('Manual!', 50, 1, 'Manual');
  assert.ok(s.chainFill > 0.99);
  s.update(CHAIN_WINDOW / 2);
  assert.ok(Math.abs(s.chainFill - 0.5) < 0.01, `fill ${s.chainFill}`);
});
test('chain names capped at 4 entries', () => {
  const s = new Scoring();
  for (let i = 0; i < 6; i++) s.trick('T' + i, 10, 1, 'T' + i);
  assert.equal(s.chainNames.length, 4);
  assert.equal(s.chainNames[3], 'T5');
});

console.log('\n== achievements ==');
test('achievement definitions are complete and unique', () => {
  const ids = new Set();
  for (const a of ACHIEVEMENTS) {
    assert.ok(a.id && a.icon && a.name && a.desc, `missing fields on ${a.id}`);
    assert.equal(typeof a.check, 'function');
    assert.ok(!ids.has(a.id), `duplicate id ${a.id}`);
    ids.add(a.id);
  }
  assert.equal(ACHIEVEMENTS.length, 17);
  assert.equal(getAchievement('first-km').name, 'Prvý kilometer');
  assert.equal(getAchievement('nope'), undefined);
});
test('achievement check functions respond to run stats', () => {
  const byId = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));
  const stats = { nearMisses: 0, halusky: 0, totalDistance: 0, photos: 0, totalMagnetsEarned: 0 };
  assert.equal(byId['first-km'].check({ distance: 1500 }, stats), true);
  assert.equal(byId['first-km'].check({ distance: 500 }, stats), false);
  assert.equal(byId['castle-crusher'].check({ summit: true }, stats), true);
  assert.equal(byId['to-devin'].check({ reachedDevin: true }, stats), true);
  assert.equal(byId['speed-demon'].check({ topSpeed: 60 }, stats), true);
  assert.equal(byId['speed-demon'].check({ topSpeed: 40 }, stats), false);
  assert.equal(byId['chain-5'].check({ bestChain: 5 }, stats), true);
  assert.equal(byId['chain-5'].check({ bestChain: 4 }, stats), false);
  assert.equal(byId['survivor'].check({ reason: 'quit', conditionLeft: 3 }, stats), true);
  assert.equal(byId['survivor'].check({ reason: 'crash', conditionLeft: 3 }, stats), false);
  assert.equal(byId['survivor'].check({ reason: 'quit', conditionLeft: 50 }, stats), false);
  stats.nearMisses = 50;
  assert.equal(byId['close-shave'].check({}, stats), true);
  stats.photos = 3;
  assert.equal(byId['photographer'].check({}, stats), true);
});
test('store persists achievement unlocks exactly once', () => {
  const backend = memBackend();
  const s1 = new Store(backend);
  assert.equal(s1.hasAchievement('first-km'), false);
  assert.equal(s1.unlockAchievement('first-km'), true);
  assert.equal(s1.unlockAchievement('first-km'), false); // no double-unlock
  const s2 = new Store(backend); // fresh instance, same backend
  assert.equal(s2.hasAchievement('first-km'), true);
  assert.deepEqual(s2.achievements, ['first-km']);
});
test('photo gallery caps at 24, newest first, counts stats', () => {
  const s = new Store(memBackend());
  for (let i = 0; i < 30; i++) s.addPhoto({ name: 'P' + i, url: 'data:x', date: '2026-01-01' });
  assert.equal(s.photos.length, 24);
  assert.equal(s.photos[0].name, 'P29'); // newest first
  assert.equal(s.photos[23].name, 'P6');
  assert.equal(s.data.stats.photos, 30);
});

console.log('\n== lightning ==');
test('lightning strikes in heavy rain and consumes once', () => {
  const w = new Weather(new Rng(7));
  w.type = 'rain';
  w.intensity = 0.9;
  w.targetIntensity = 0.9;
  w.timer = 999;
  w.lightningT = 0.001;
  w.update(1 / 60);
  assert.equal(w.flash, 1);
  assert.equal(w.consumeLightning(), true);
  assert.equal(w.consumeLightning(), false); // already consumed
});
test('no lightning in clear weather', () => {
  const w = new Weather(new Rng(7));
  w.type = 'clear';
  w.intensity = 0;
  w.targetIntensity = 0;
  w.timer = 999;
  w.lightningT = 0.001;
  for (let i = 0; i < 60; i++) w.update(1 / 60);
  assert.equal(w.consumeLightning(), false);
  assert.equal(w.flash, 0);
});
test('lightning flash decays over time', () => {
  const w = new Weather(new Rng(7));
  w.type = 'rain';
  w.intensity = 0.9;
  w.targetIntensity = 0.9;
  w.timer = 999;
  w.lightningT = 0.001;
  w.update(1 / 60);
  assert.equal(w.flash, 1);
  w.lightningT = 999; // prevent re-strike
  for (let i = 0; i < 30; i++) w.update(1 / 60); // 0.5 s
  assert.ok(w.flash < 0.1, `flash ${w.flash}`);
});

console.log('\n== game feel: hit-stop, slow-mo, photo mode ==');
test('hit-stop freezes simulation time', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  game.hitStopT = 0.09;
  assert.equal(game._computeSimDt(1 / 60), 0);
  assert.ok(game.hitStopT < 0.09, 'hit-stop timer should decrement');
});
test('slow-mo scales simulation time', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  game.slowMoT = 1;
  game.slowMoScale = 0.5;
  assert.ok(Math.abs(game._computeSimDt(1 / 60) - 0.5 / 60) < 1e-9);
});
test('photo mode slows simulation to 0.25x', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  game.photoMode = { t: 1, name: 'Test', key: 'x', captured: false };
  assert.ok(Math.abs(game._computeSimDt(1 / 60) - 0.25 / 60) < 1e-9);
  game.photoMode = null;
});
test('endRun evaluates and records achievements once', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  game.player.distanceM = 1500; // earns first-km
  game.player.topSpeed = 60;    // earns speed-demon
  game.endRun('quit');
  const rec = game.lastResult.record;
  assert.ok(rec.achievements.includes('first-km'), `got ${rec.achievements}`);
  assert.ok(rec.achievements.includes('speed-demon'), `got ${rec.achievements}`);
  assert.ok(st.store.hasAchievement('first-km'));
  // second run: already unlocked, not re-awarded
  game.startRun(false);
  game.player.distanceM = 2000;
  game.endRun('quit');
  assert.ok(!game.lastResult.record.achievements.includes('first-km'));
});
test('live achievement unlock fires onAchievement callback', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  let unlocked = null;
  game.cb.onAchievement = (a) => { unlocked = a; };
  game.startRun(false);
  game.player.distanceM = 1200;
  game.player.topSpeed = 60;
  game._checkAchievementsLive();
  assert.ok(unlocked, 'expected a live unlock');
  assert.ok(st.store.hasAchievement(unlocked.id));
});

console.log('\n== 30x integration: ghost, buffering, director, settings ==');
test('ghost storage roundtrip', () => {
  const backend = memBackend();
  const s1 = new Store(backend);
  assert.equal(s1.ghost, null);
  s1.saveGhost({ v: 1, hz: 10, samples: [0, 0, 0, 10, 0, 0.5], distanceM: 10, score: 100, date: '2026-01-01', bikeId: 'city' });
  const s2 = new Store(backend);
  assert.equal(s2.ghost.distanceM, 10);
  assert.equal(s2.ghost.samples.length, 6);
  assert.equal(s2.ghost.bikeId, 'city');
});
test('best run is saved as a ghost and replayed on the next run', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  for (let i = 0; i < 60 * 5; i++) { game.update(1 / 60); st.input.endFrame(); }
  const dist = game.player.distanceM;
  game.endRun('quit');
  const saved = st.store.ghost;
  assert.ok(saved && saved.samples.length >= 6, 'ghost not saved');
  assert.ok(Math.abs(saved.distanceM - dist) < 2, `ghost distance ${saved.distanceM} vs run ${dist}`);
  // next run replays it
  game.startRun(false);
  assert.ok(game.ghostPlayer, 'ghost player not created');
  for (let i = 0; i < 30; i++) { game.update(1 / 60); st.input.endFrame(); }
  const hud = game.hudState();
  assert.equal(typeof hud.ghostGap, 'number');
});
test('beating the ghost flags the run and unlocks the achievement', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  // plant a short ghost
  st.store.saveGhost({ v: 1, hz: 10, samples: [0, 0, 0, 5, 0, 0.5, 10, 0, 0.5], distanceM: 10, score: 1, date: '2026-01-01', bikeId: 'city' });
  game.startRun(false);
  assert.ok(game.ghostPlayer);
  game.player.cameraZ = 50 * UNITS_PER_M; // 50 m — past the ghost's final 10 m
  game.update(1 / 60);
  st.input.endFrame();
  assert.equal(game.ghostBeaten, true);
  game.endRun('quit');
  assert.equal(game.lastResult.run.ghostBeaten, true);
  assert.ok(game.lastResult.record.achievements.includes('ghost-buster'), `got ${game.lastResult.record.achievements}`);
});
test('hop buffering: a press just before landing still hops', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  const p = game.player;
  p.hopY = 30; p.hopV = -600; p.grounded = false; // falling, lands in ~3 frames
  st.input.press('hop');                            // pressed while airborne
  let hopped = false;
  for (let i = 0; i < 10; i++) {
    game.update(1 / 60);
    st.input.endFrame();
    if (p.hopY > 0 && p.hopV > 0) { hopped = true; break; }
  }
  assert.ok(hopped, 'buffered hop did not fire on landing');
});
test('director grace zone engages after a crash', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  assert.ok(game.director, 'director missing');
  assert.equal(game.world.director, game.director);
  const d0 = game.player.distanceM;
  game.director.registerCrash(d0);
  assert.ok(game.director.inGraceZone(d0 + 10));
  assert.ok(!game.director.inGraceZone(d0 + 200));
});
test('reduceFlashing setting persists', () => {
  const backend = memBackend();
  const s1 = new Store(backend);
  assert.equal(s1.settings.reduceFlashing, false);
  s1.setSetting('reduceFlashing', true);
  const s2 = new Store(backend);
  assert.equal(s2.settings.reduceFlashing, true);
});

console.log('\n== 5x integration: upgrades, time attack, filters ==');
test('upgrade purchase deducts magnets and persists', () => {
  const st = makeStubs();
  st.store.addMagnets(1000);
  const u = new Upgrades(st.store.data.upgrades);
  const r = u.buy('city', 'speed', st.store.magnets);
  assert.ok(r.ok);
  assert.equal(r.spent, 150);
  st.store.spendMagnets(r.spent);
  st.store.data.upgrades = u.serialize();
  st.store.save();
  assert.equal(st.store.magnets, 850);
  const u2 = new Upgrades(st.store.data.upgrades);
  assert.equal(u2.getTier('city', 'speed'), 1);
});
test('upgrades apply to the player at run start', () => {
  const st = makeStubs();
  st.store.data.upgrades = { city: { speed: 3, handling: 0, stamina: 3 } };
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  const base = getBike('city');
  assert.ok(game.player.bike.stats.topSpeed > base.stats.topSpeed, 'top speed not upgraded');
  assert.ok(Math.abs(game.player.staminaMax - 124) < 1e-9, `staminaMax ${game.player.staminaMax}`);
  assert.ok(Math.abs(game.player.stamina - 124) < 1e-9);
});
test('time attack finishes at 3 km, awards medal, saves best', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false, 'timeattack');
  assert.ok(game.ta, 'time attack not started');
  assert.equal(game.ghostRecorder, null); // no ghost recording in TA mode
  game.player.cameraZ = 2990 * UNITS_PER_M;
  game.player.speed = 2000;
  let finished = false;
  for (let i = 0; i < 180 && !finished; i++) {
    game.update(1 / 60);
    st.input.endFrame();
    if (game.state === 'results') finished = true;
  }
  assert.ok(finished, 'time attack did not finish');
  const run = game.lastResult.run;
  assert.equal(run.mode, 'timeattack');
  assert.ok(run.taTime > 0, 'no ta time');
  assert.ok(run.taMedal === null || ['gold', 'silver', 'bronze'].includes(run.taMedal));
  assert.ok(st.store.data.timeAttack, 'best not saved');
  assert.ok(Math.abs(st.store.data.timeAttack.timeSec - run.taTime) < 1e-9);
});
test('time attack HUD state exposes clock and checkpoint', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false, 'timeattack');
  for (let i = 0; i < 30; i++) { game.update(1 / 60); st.input.endFrame(); }
  const hud = game.hudState();
  assert.equal(hud.mode, 'timeattack');
  assert.ok(typeof hud.taTime === 'string' && hud.taTime.includes(':'), `taTime ${hud.taTime}`);
});
test('photo filter cycles and persists', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  st.input.press('filter');
  game.update(1 / 60);
  st.input.endFrame();
  assert.equal(st.store.settings.photoFilter, 'noir');
  st.input.press('filter');
  game.update(1 / 60);
  st.input.endFrame();
  assert.equal(st.store.settings.photoFilter, 'sepia');
});
test('grinding on rails with wheelie engaged scores points', () => {
  const st = makeStubs();
  const game = new Game({ ...st, sprites: new Map() });
  game.startRun(false);
  game._collisions = () => {}; // avoid tram crashes during the test
  const segs = game.world.segments;
  let idx = -1;
  for (let i = 0; i < segs.length; i++) {
    if (segs[i].props.some((pr) => pr.decal && pr.type === 'rails')) { idx = i; break; }
  }
  assert.ok(idx >= 0, 'no rails segment in world');
  game.player.cameraZ = idx * SEG_LEN - PLAYER_Z + 100; // playerZ lands mid-segment
  game.player.speed = 2000;
  st.input.held.add('wheelie');
  const score0 = game.scoring.score;
  let engaged = false;
  for (let i = 0; i < 30; i++) {
    game.update(1 / 60);
    st.input.endFrame();
    if (game.grind.elapsed > 0) { engaged = true; break; }
  }
  assert.ok(engaged, 'grind never engaged');
  assert.ok(game.scoring.score > score0, 'grind scored no points');
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
