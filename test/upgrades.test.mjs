// Upgrades tests — run with: node test/upgrades.test.mjs
// Costs, effect multipliers, applyUpgrades stat mapping, Upgrades purchase
// flow and serialize roundtrip. Pure logic, no DOM.

import assert from 'node:assert/strict';
import {
  UPGRADE_STATS,
  MAX_TIER,
  UPGRADE_COSTS,
  UPGRADE_STAT_FIELDS,
  upgradeCost,
  upgradeEffect,
  applyUpgrades,
  Upgrades,
} from '../js/game/upgrades.js';
import { BIKES, getBike } from '../js/game/bikes.js';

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

function approx(a, b, eps = 1e-9) {
  return Math.abs(a - b) <= eps;
}

console.log('\n== upgrades: constants ==');
test('exported constants match spec', () => {
  assert.deepEqual(UPGRADE_STATS, ['speed', 'handling', 'stamina']);
  assert.equal(MAX_TIER, 3);
  assert.deepEqual(UPGRADE_COSTS, [150, 400, 900]);
  assert.deepEqual(UPGRADE_STAT_FIELDS, { speed: 'topSpeed', handling: 'grip', stamina: 'boost' });
});

console.log('\n== upgrades: upgradeCost ==');
test('cost per tier and null at max', () => {
  assert.equal(upgradeCost(0), 150);
  assert.equal(upgradeCost(1), 400);
  assert.equal(upgradeCost(2), 900);
  assert.equal(upgradeCost(3), null);
  assert.equal(upgradeCost(MAX_TIER), null);
});
test('out-of-range tiers clamp before lookup', () => {
  assert.equal(upgradeCost(99), null);  // clamps to MAX_TIER -> null
  assert.equal(upgradeCost(-3), 150);   // clamps to 0
  assert.equal(upgradeCost(1.9), 400);  // fractions floor
  assert.equal(upgradeCost(undefined), 150);
  assert.equal(upgradeCost(NaN), 150);
});

console.log('\n== upgrades: upgradeEffect ==');
test('tier 0 is exactly 1 for every stat', () => {
  for (const stat of UPGRADE_STATS) {
    assert.equal(upgradeEffect(stat, 0), 1);
  }
});
test('documented maxima at tier 3 (1.12 / 1.18 / 1.24)', () => {
  assert.ok(approx(upgradeEffect('speed', 3), 1.12));
  assert.ok(approx(upgradeEffect('handling', 3), 1.18));
  assert.ok(approx(upgradeEffect('stamina', 3), 1.24));
});
test('per-tier steps match spec (0.04 / 0.06 / 0.08)', () => {
  assert.ok(approx(upgradeEffect('speed', 1), 1.04));
  assert.ok(approx(upgradeEffect('speed', 2), 1.08));
  assert.ok(approx(upgradeEffect('handling', 1), 1.06));
  assert.ok(approx(upgradeEffect('handling', 2), 1.12));
  assert.ok(approx(upgradeEffect('stamina', 1), 1.08));
  assert.ok(approx(upgradeEffect('stamina', 2), 1.16));
});
test('monotonic strictly increasing per stat over 0..MAX_TIER', () => {
  for (const stat of UPGRADE_STATS) {
    let prev = upgradeEffect(stat, 0);
    for (let t = 1; t <= MAX_TIER; t++) {
      const v = upgradeEffect(stat, t);
      assert.ok(v > prev, `${stat} not monotonic at tier ${t}`);
      prev = v;
    }
  }
});
test('clamps out-of-range tiers', () => {
  for (const stat of UPGRADE_STATS) {
    assert.equal(upgradeEffect(stat, -2), upgradeEffect(stat, 0));
    assert.equal(upgradeEffect(stat, 99), upgradeEffect(stat, MAX_TIER));
    assert.equal(upgradeEffect(stat, undefined), 1);
    assert.equal(upgradeEffect(stat, NaN), 1);
    assert.equal(upgradeEffect(stat, 2.7), upgradeEffect(stat, 2));
  }
});
test('unknown stat throws', () => {
  assert.throws(() => upgradeEffect('accel', 1));
  assert.throws(() => upgradeEffect('topSpeed', 1));
  assert.throws(() => upgradeEffect('', 1));
  assert.throws(() => upgradeEffect(undefined, 1));
  assert.throws(() => upgradeEffect('constructor', 1));
});

console.log('\n== upgrades: applyUpgrades ==');
test('multiplies topSpeed / grip / boost, leaves other stats untouched', () => {
  const bike = getBike('city'); // all stats 1.0
  const up = applyUpgrades(bike, { speed: 1, handling: 2, stamina: 3 });
  assert.ok(approx(up.stats.topSpeed, 1.04));
  assert.ok(approx(up.stats.grip, 1.12));
  assert.ok(approx(up.stats.boost, 1.24));
  assert.equal(up.stats.accel, bike.stats.accel);
  assert.equal(up.stats.hop, bike.stats.hop);
  assert.equal(up.stats.durability, bike.stats.durability);
});
test('does not mutate the input bike and returns new objects', () => {
  const bike = getBike('road');
  const snapshot = JSON.parse(JSON.stringify(bike));
  const up = applyUpgrades(bike, { speed: 3, handling: 3, stamina: 3 });
  assert.deepEqual(bike, snapshot);
  assert.notEqual(up, bike);
  assert.notEqual(up.stats, bike.stats);
  assert.ok(up.stats.topSpeed > bike.stats.topSpeed);
  assert.equal(up.id, bike.id);
  assert.equal(up.name, bike.name);
});
test('undefined, null and partial tiers are safe', () => {
  const bike = getBike('bmx');
  const base = applyUpgrades(bike, undefined);
  assert.deepEqual(base.stats, bike.stats);
  assert.notEqual(base.stats, bike.stats);
  assert.deepEqual(applyUpgrades(bike, null).stats, bike.stats);
  assert.deepEqual(applyUpgrades(bike, {}).stats, bike.stats);
  const partial = applyUpgrades(bike, { speed: 2 });
  assert.ok(approx(partial.stats.topSpeed, bike.stats.topSpeed * 1.08));
  assert.equal(partial.stats.grip, bike.stats.grip);
  assert.equal(partial.stats.boost, bike.stats.boost);
});
test('applies correctly across the whole BIKES roster at max tiers', () => {
  const snapshot = JSON.parse(JSON.stringify(BIKES));
  for (const bike of BIKES) {
    const up = applyUpgrades(bike, { speed: 3, handling: 3, stamina: 3 });
    assert.ok(approx(up.stats.topSpeed, bike.stats.topSpeed * 1.12), `${bike.id} topSpeed`);
    assert.ok(approx(up.stats.grip, bike.stats.grip * 1.18), `${bike.id} grip`);
    assert.ok(approx(up.stats.boost, bike.stats.boost * 1.24), `${bike.id} boost`);
  }
  assert.deepEqual(BIKES, snapshot); // roster never mutated
});
test('rejects a bike without stats', () => {
  assert.throws(() => applyUpgrades(null, { speed: 1 }));
  assert.throws(() => applyUpgrades({ id: 'x' }, { speed: 1 }));
});

console.log('\n== upgrades: Upgrades class ==');
test('getTier defaults to 0 for absent bikes, stats and unknown stats', () => {
  const u = new Upgrades();
  assert.equal(u.getTier('city', 'speed'), 0);
  assert.equal(u.getTier('nope', 'speed'), 0);
  assert.equal(u.getTier('city', 'bogus'), 0);
  assert.deepEqual(u.getTiers('city'), { speed: 0, handling: 0, stamina: 0 });
  assert.deepEqual(new Upgrades(null).getTiers('city'), { speed: 0, handling: 0, stamina: 0 });
});
test('constructor stores a sanitized deep copy', () => {
  const src = { city: { speed: 2, handling: 99, stamina: -1 }, road: { speed: 1 } };
  const u = new Upgrades(src);
  src.city.speed = 0; // mutating the source afterwards must not leak in
  assert.equal(u.getTier('city', 'speed'), 2);
  assert.equal(u.getTier('city', 'handling'), MAX_TIER); // 99 clamped to 3
  assert.equal(u.getTier('city', 'stamina'), 0);         // -1 clamped to 0
  assert.equal(u.getTier('road', 'speed'), 1);
  assert.equal(u.getTier('road', 'handling'), 0);        // missing -> 0
});
test('getTiers returns an independent copy', () => {
  const u = new Upgrades({ city: { speed: 1, handling: 2, stamina: 3 } });
  const tiers = u.getTiers('city');
  assert.deepEqual(tiers, { speed: 1, handling: 2, stamina: 3 });
  tiers.speed = 0;
  assert.equal(u.getTier('city', 'speed'), 1);
});
test('buy success path: spent, tier increments, serialize reflects it', () => {
  const u = new Upgrades();
  assert.deepEqual(u.buy('city', 'speed', 1000), { ok: true, spent: 150, tier: 1 });
  assert.equal(u.getTier('city', 'speed'), 1);
  assert.deepEqual(u.buy('city', 'speed', 1000), { ok: true, spent: 400, tier: 2 });
  assert.deepEqual(u.buy('city', 'speed', 1000), { ok: true, spent: 900, tier: 3 });
  assert.equal(u.getTier('city', 'speed'), 3);
  assert.deepEqual(u.serialize(), { city: { speed: 3, handling: 0, stamina: 0 } });
});
test('buy at max tier returns reason max and changes nothing', () => {
  const u = new Upgrades({ city: { speed: 3, handling: 0, stamina: 0 } });
  const before = u.serialize();
  assert.deepEqual(u.buy('city', 'speed', 999999), { ok: false, reason: 'max' });
  assert.deepEqual(u.serialize(), before);
  assert.equal(u.getTier('city', 'speed'), 3);
});
test('buy with insufficient magnets returns reason funds and changes nothing', () => {
  const u = new Upgrades();
  const before = u.serialize();
  assert.deepEqual(u.buy('city', 'handling', 149), { ok: false, reason: 'funds' });
  assert.deepEqual(u.buy('city', 'handling', 0), { ok: false, reason: 'funds' });
  assert.deepEqual(u.serialize(), before);
  assert.equal(u.getTier('city', 'handling'), 0);
  const exact = u.buy('city', 'handling', 150); // exactly enough works
  assert.deepEqual(exact, { ok: true, spent: 150, tier: 1 });
});
test('buy with a bad stat returns reason stat and changes nothing', () => {
  const u = new Upgrades();
  const before = u.serialize();
  assert.deepEqual(u.buy('city', 'accel', 1000), { ok: false, reason: 'stat' });
  assert.deepEqual(u.buy('city', 'topSpeed', 1000), { ok: false, reason: 'stat' });
  assert.deepEqual(u.buy('city', '', 1000), { ok: false, reason: 'stat' });
  assert.deepEqual(u.serialize(), before);
});
test('tiers are per-bike and per-stat', () => {
  const u = new Upgrades();
  u.buy('city', 'speed', 150);
  assert.equal(u.getTier('city', 'speed'), 1);
  assert.equal(u.getTier('road', 'speed'), 0);
  assert.equal(u.getTier('city', 'handling'), 0);
});
test('canUpgrade matches buy outcomes', () => {
  const u = new Upgrades();
  assert.equal(u.canUpgrade('city', 'speed', 149), false);
  assert.equal(u.canUpgrade('city', 'speed', 150), true);
  assert.equal(u.buy('city', 'speed', 150).ok, true); // tier 1, next cost 400
  assert.equal(u.canUpgrade('city', 'speed', 399), false);
  assert.equal(u.canUpgrade('city', 'speed', 400), true);
  u.buy('city', 'speed', 400);
  u.buy('city', 'speed', 900); // tier 3
  assert.equal(u.getTier('city', 'speed'), 3);
  assert.equal(u.canUpgrade('city', 'speed', 1000000), false); // maxed
  assert.deepEqual(u.buy('city', 'speed', 1000000), { ok: false, reason: 'max' });
  assert.equal(u.canUpgrade('city', 'bogus', 1000), false);
  assert.deepEqual(u.buy('city', 'bogus', 1000), { ok: false, reason: 'stat' });
  // matrix cross-check on fresh instances: canUpgrade === buy().ok
  for (const magnets of [0, 149, 150, 399, 400, 900, 5000]) {
    for (const stat of UPGRADE_STATS) {
      const fresh = new Upgrades();
      assert.equal(
        fresh.canUpgrade('city', stat, magnets),
        fresh.buy('city', stat, magnets).ok,
        `canUpgrade/buy mismatch for ${stat} @ ${magnets}`,
      );
    }
  }
});
test('serialize roundtrip through a fresh Upgrades preserves tiers', () => {
  const u = new Upgrades({
    city: { speed: 1, handling: 2, stamina: 3 },
    road: { speed: 3, handling: 3, stamina: 3 },
  });
  u.buy('bmx', 'stamina', 150);
  const saved = JSON.parse(JSON.stringify(u.serialize())); // simulate storage
  const u2 = new Upgrades(saved);
  assert.deepEqual(u2.serialize(), u.serialize());
  for (const bikeId of ['city', 'road', 'bmx']) {
    assert.deepEqual(u2.getTiers(bikeId), u.getTiers(bikeId));
  }
  // the restored instance keeps purchasing from the right tier/cost
  assert.deepEqual(u2.buy('city', 'speed', 400), { ok: true, spent: 400, tier: 2 });
  assert.deepEqual(u2.buy('road', 'speed', 999999), { ok: false, reason: 'max' });
});
test('serialize returns an independent copy', () => {
  const u = new Upgrades({ city: { speed: 2, handling: 0, stamina: 0 } });
  const s = u.serialize();
  s.city.speed = 0;
  assert.equal(u.getTier('city', 'speed'), 2);
});

console.log('\n== upgrades: integration with bikes ==');
test('Upgrades tiers feed applyUpgrades for a real bike', () => {
  const u = new Upgrades();
  u.buy('road', 'speed', 150); // tier 1
  u.buy('road', 'speed', 400); // tier 2
  const road = getBike('road');
  const tuned = applyUpgrades(road, u.getTiers('road'));
  assert.ok(approx(tuned.stats.topSpeed, road.stats.topSpeed * 1.08));
  assert.equal(tuned.stats.grip, road.stats.grip);
  assert.equal(tuned.stats.boost, road.stats.boost);
  assert.equal(road.stats.topSpeed, 1.18); // source bike untouched
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
