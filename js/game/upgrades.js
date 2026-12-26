// Bike upgrade system - meta-progression: spend magnets on per-bike stat tiers.
// Pure logic, no DOM access, unit-testable in node.
//
// Stat mapping (bike stats are defined in game/bikes.js, consumed in
// game/player.js):
//   speed    -> stats.topSpeed  max speed: BASE_MAX_SPEED * stats.topSpeed
//   handling -> stats.grip      steering response: steerRate = 3.1 * grip * ...
//                               (bikes.js blurbs label grip as "Handling")
//   stamina  -> stats.boost     regenerating effort meter: wheelie/pickup regen
//                               scales with stats.boost (24 * boost * dt) and the
//                               0..100 meter auto-spends at full for a speed
//                               burst - the bike-stat analog of a stamina pool
//                               plus regen (e-bike: "battery assist recharges
//                               your boost fast", boost 1.6).
//                               Note: Player's sprint-stamina pool is hardcoded
//                               in player.js and not driven by bike stats.
//
// Tiers run 0..MAX_TIER per bike per stat. Costs are paid in magnets; this
// module never touches storage - the caller deducts `spent` via
// Store.spendMagnets (core/storage.js) and persists serialize() output.

export const UPGRADE_STATS = ['speed', 'handling', 'stamina'];
export const MAX_TIER = 3;
export const UPGRADE_COSTS = [150, 400, 900]; // magnets to go 0->1, 1->2, 2->3

// Which bike stats field each upgrade stat multiplies (see header comment).
export const UPGRADE_STAT_FIELDS = {
  speed: 'topSpeed',
  handling: 'grip',
  stamina: 'boost',
};

const EFFECT_PER_TIER = { speed: 0.04, handling: 0.06, stamina: 0.08 };

// Own-property helpers: plain objects, safe for any key ('__proto__', ...).
function own(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

function setOwn(obj, key, value) {
  Object.defineProperty(obj, key, {
    value, enumerable: true, writable: true, configurable: true,
  });
}

/** Clamp any tier-ish value to an integer 0..MAX_TIER (NaN/undefined -> 0). */
function clampTier(tier) {
  const n = Math.floor(Number(tier)) || 0;
  return Math.min(MAX_TIER, Math.max(0, n));
}

/**
 * Magnets needed to go from `tier` to tier+1.
 * Returns null when tier >= MAX_TIER (nothing left to buy).
 * Out-of-range tiers are clamped to 0..MAX_TIER first, fractions floored.
 */
export function upgradeCost(tier) {
  const t = clampTier(tier);
  return t >= MAX_TIER ? null : UPGRADE_COSTS[t];
}

/**
 * Stat multiplier at `tier` (clamped to 0..MAX_TIER, fractions floored):
 *   speed 1 + 0.04*tier (top speed), handling 1 + 0.06*tier (steering
 *   response), stamina 1 + 0.08*tier (stamina pool and regen).
 * Tier 0 is exactly 1; tier 3 maxima: speed 1.12, handling 1.18, stamina 1.24.
 * Throws on an unknown stat name.
 */
export function upgradeEffect(stat, tier) {
  if (!UPGRADE_STATS.includes(stat)) {
    throw new Error(`upgradeEffect: unknown stat '${stat}'`);
  }
  return 1 + EFFECT_PER_TIER[stat] * clampTier(tier);
}

/**
 * Return a NEW bike object with upgrade multipliers applied to its stats.
 * Never mutates `bike` or `bike.stats`; stats is a fresh flat copy, other
 * bike fields are shared (shallow copy). `tiers` may be undefined, null or
 * partial ({ speed, handling, stamina }); missing/invalid entries count as
 * tier 0, whose multiplier is exactly 1. Fields a bike does not have are
 * skipped. Throws when `bike` has no stats object.
 */
export function applyUpgrades(bike, tiers) {
  if (!bike || typeof bike !== 'object' || !bike.stats || typeof bike.stats !== 'object') {
    throw new Error('applyUpgrades: expected a bike object with stats');
  }
  const t = tiers && typeof tiers === 'object' ? tiers : {};
  const stats = { ...bike.stats };
  for (const stat of UPGRADE_STATS) {
    const field = UPGRADE_STAT_FIELDS[stat];
    if (typeof stats[field] !== 'number') continue; // bike lacks this field
    stats[field] *= upgradeEffect(stat, own(t, stat));
  }
  return { ...bike, stats };
}

/**
 * Per-bike upgrade tiers plus magnet-cost purchase logic.
 * Data shape: { [bikeId]: { speed: 0..3, handling: 0..3, stamina: 0..3 } }.
 * The constructor stores a sanitized deep copy: unknown stats are dropped,
 * tiers are clamped to 0..MAX_TIER, missing stats default to 0, non-object
 * entries are skipped. bikeId is any string; validating it against BIKES is
 * the caller's job. This class never persists anything itself.
 */
export class Upgrades {
  constructor(data) {
    this.data = {};
    const src = data && typeof data === 'object' ? data : {};
    for (const bikeId of Object.keys(src)) {
      const entry = src[bikeId];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const clean = { speed: 0, handling: 0, stamina: 0 };
      for (const stat of UPGRADE_STATS) clean[stat] = clampTier(own(entry, stat));
      setOwn(this.data, bikeId, clean);
    }
  }

  /** Tier 0..MAX_TIER for one stat; 0 when the bike/stat is absent or unknown. */
  getTier(bikeId, stat) {
    if (!UPGRADE_STATS.includes(stat)) return 0;
    const entry = own(this.data, bikeId);
    return entry ? clampTier(entry[stat]) : 0;
  }

  /** { speed, handling, stamina } copy for a bike (zeros when absent). */
  getTiers(bikeId) {
    const out = { speed: 0, handling: 0, stamina: 0 };
    for (const stat of UPGRADE_STATS) out[stat] = this.getTier(bikeId, stat);
    return out;
  }

  /** True when the stat can be bought now: tier < MAX and magnets >= cost. */
  canUpgrade(bikeId, stat, magnets) {
    if (!UPGRADE_STATS.includes(stat)) return false;
    const cost = upgradeCost(this.getTier(bikeId, stat));
    return cost !== null && Number(magnets) >= cost;
  }

  /**
   * Buy one tier. On success returns { ok: true, spent, tier } (spent is the
   * magnets the caller should deduct, tier is the new tier) and increments
   * the tier. On failure returns { ok: false, reason } with reason
   * 'stat' (unknown stat), 'max' (already at MAX_TIER) or 'funds' (not
   * enough magnets), and changes no state.
   */
  buy(bikeId, stat, magnets) {
    if (!UPGRADE_STATS.includes(stat)) return { ok: false, reason: 'stat' };
    const tier = this.getTier(bikeId, stat);
    const cost = upgradeCost(tier);
    if (cost === null) return { ok: false, reason: 'max' };
    if (!(Number(magnets) >= cost)) return { ok: false, reason: 'funds' };
    let entry = own(this.data, bikeId);
    if (!entry) {
      entry = { speed: 0, handling: 0, stamina: 0 };
      setOwn(this.data, bikeId, entry);
    }
    entry[stat] = tier + 1;
    return { ok: true, spent: cost, tier: tier + 1 };
  }

  /** Deep copy of all tiers, ready for JSON storage. */
  serialize() {
    const out = {};
    for (const bikeId of Object.keys(this.data)) {
      const e = this.data[bikeId];
      setOwn(out, bikeId, {
        speed: e.speed,
        handling: e.handling,
        stamina: e.stamina,
      });
    }
    return out;
  }
}
