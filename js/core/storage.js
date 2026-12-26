// Persistent progress & settings via localStorage.
// The backend is injectable so this module stays testable in node
// (no DOM access at import time).

const KEY = 'bajk-bratislava-v1';

export const DEFAULT_DATA = {
  settings: {
    master: 80,
    music: 55,
    sfx: 85,
    quality: 'auto',      // 'auto' | 'high' | 'low'
    shake: true,
    speedlines: true,
    reduceFlashing: false, // photosensitivity mode (WCAG 2.3.1): caps flash overlays
    photoFilter: 'none',    // photo mode filter: none | noir | sepia | sunset | sk
    muted: false,
  },
  magnets: 0,             // spendable currency
  totalMagnetsEarned: 0,
  unlockedBikes: ['city'],
  selectedBike: 'city',
  stats: {
    totalDistance: 0,     // meters, lifetime
    rides: 0,
    bestScore: 0,
    bestDistance: 0,
    bestCombo: 1,
    nearMisses: 0,
    halusky: 0,
    topSpeed: 0,
    photos: 0,
  },
  leaderboard: [],        // [{score, distance, district, date, daily}]
  daily: {},              // { 'YYYY-MM-DD': bestScore }
  achievements: [],       // unlocked achievement ids
  photos: [],             // [{ name, url, date }] — landmark photo gallery (max 24)
  ghost: null,            // best-run ghost: { v, hz, samples, distanceM, score, date, bikeId }
  upgrades: {},           // { [bikeId]: { speed: 0..3, handling: 0..3, stamina: 0..3 } }
  timeAttack: null,       // best Time Attack run: { timeSec, splits: number[], medal }
  seenHowto: false,
};

function deepMerge(base, over) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const k of Object.keys(over || {})) {
    if (
      over[k] && typeof over[k] === 'object' && !Array.isArray(over[k]) &&
      base && typeof base[k] === 'object' && !Array.isArray(base[k])
    ) {
      out[k] = deepMerge(base[k], over[k]);
    } else if (over[k] !== undefined) {
      out[k] = over[k];
    }
  }
  return out;
}

export class Store {
  /**
   * @param {{getItem(k:string):string|null, setItem(k:string,v:string):void, removeItem(k:string):void}} [backend]
   *        Defaults to window.localStorage when available.
   */
  constructor(backend) {
    if (backend) {
      this.backend = backend;
    } else if (typeof localStorage !== 'undefined') {
      this.backend = localStorage;
    } else {
      // In-memory fallback (node tests, private mode failures)
      const mem = new Map();
      this.backend = {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null),
        setItem: (k, v) => mem.set(k, String(v)),
        removeItem: (k) => mem.delete(k),
      };
    }
    this.data = this._load();
  }

  _load() {
    try {
      const raw = this.backend.getItem(KEY);
      if (!raw) return structuredClone(DEFAULT_DATA);
      return deepMerge(structuredClone(DEFAULT_DATA), JSON.parse(raw));
    } catch {
      return structuredClone(DEFAULT_DATA);
    }
  }

  save() {
    try {
      this.backend.setItem(KEY, JSON.stringify(this.data));
    } catch { /* storage full/blocked — keep playing in memory */ }
  }

  reset() {
    this.data = structuredClone(DEFAULT_DATA);
    this.save();
  }

  // ---- settings ----
  get settings() { return this.data.settings; }
  setSetting(key, value) {
    this.data.settings[key] = value;
    this.save();
  }

  // ---- currency & bikes ----
  addMagnets(n) {
    this.data.magnets += n;
    this.data.totalMagnetsEarned += n;
    this.save();
  }
  spendMagnets(n) {
    if (this.data.magnets < n) return false;
    this.data.magnets -= n;
    this.save();
    return true;
  }
  unlockBike(id) {
    if (!this.data.unlockedBikes.includes(id)) {
      this.data.unlockedBikes.push(id);
      this.save();
    }
  }
  isUnlocked(id) { return this.data.unlockedBikes.includes(id); }
  selectBike(id) {
    if (this.isUnlocked(id)) {
      this.data.selectedBike = id;
      this.save();
    }
  }

  // ---- run results ----
  /**
   * Record a finished run. Returns { isBest, unlocks: [bikeId], rank }.
   * `bikes` is the BIKE list from game/bikes.js (passed in to avoid a cycle).
   */
  recordRun(run, bikes) {
    const s = this.data.stats;
    const prevBest = s.bestScore;
    s.rides += 1;
    s.totalDistance += run.distance;
    s.nearMisses += run.nearMisses;
    s.halusky += run.halusky;
    s.bestCombo = Math.max(s.bestCombo, run.bestCombo);
    s.bestDistance = Math.max(s.bestDistance, run.distance);
    s.topSpeed = Math.max(s.topSpeed, run.topSpeed);
    const isBest = run.score > prevBest;
    if (isBest) s.bestScore = run.score;

    // Leaderboard (top 5)
    const entry = {
      score: Math.round(run.score),
      distance: Math.round(run.distance),
      district: run.district,
      date: run.date,
      daily: !!run.daily,
    };
    this.data.leaderboard.push(entry);
    this.data.leaderboard.sort((a, b) => b.score - a.score);
    this.data.leaderboard = this.data.leaderboard.slice(0, 5);
    const rank = this.data.leaderboard.indexOf(entry);

    // Daily best
    let dailyBest = false;
    if (run.daily && run.date) {
      const prev = this.data.daily[run.date] || 0;
      if (run.score > prev) {
        this.data.daily[run.date] = Math.round(run.score);
        dailyBest = true;
      }
      // Prune old daily entries (keep last 30)
      const keys = Object.keys(this.data.daily).sort();
      while (keys.length > 30) delete this.data.daily[keys.shift()];
    }

    // Magnet bonus: 1 magnet per 250 score, awarded at end of run
    const bonus = Math.floor(run.score / 250);
    if (bonus > 0) this.addMagnets(bonus);

    // Bike unlocks by lifetime distance
    const unlocks = [];
    for (const b of bikes) {
      if (b.unlockKm && !this.isUnlocked(b.id) && s.totalDistance >= b.unlockKm * 1000) {
        this.unlockBike(b.id);
        unlocks.push(b.id);
      }
    }

    this.save();
    return { isBest, unlocks, rank, magnetBonus: bonus, dailyBest };
  }

  get bestScore() { return this.data.stats.bestScore; }
  get magnets() { return this.data.magnets; }
  get leaderboard() { return this.data.leaderboard; }
  dailyBest(dateKey) { return this.data.daily[dateKey] || 0; }

  // ---- achievements ----
  hasAchievement(id) { return this.data.achievements.includes(id); }
  /** Returns true if newly unlocked. */
  unlockAchievement(id) {
    if (this.data.achievements.includes(id)) return false;
    this.data.achievements.push(id);
    this.save();
    return true;
  }
  get achievements() { return this.data.achievements; }

  // ---- photo gallery ----
  addPhoto(photo) {
    this.data.photos.unshift(photo);
    if (this.data.photos.length > 24) this.data.photos.length = 24;
    this.data.stats.photos = (this.data.stats.photos || 0) + 1;
    this.save();
  }
  get photos() { return this.data.photos; }

  // ---- best-run ghost ----
  get ghost() { return this.data.ghost; }
  saveGhost(g) {
    this.data.ghost = g;
    this.save();
  }
}
