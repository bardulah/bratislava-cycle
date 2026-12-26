// Achievement definitions. Pure data + check functions — node-testable.
// check(run, stats, store) → boolean. `run` is the per-run stats object
// assembled by Game; `stats` is store.data.stats; `store` for streak checks.

export const ACHIEVEMENTS = [
  {
    id: 'first-km', icon: '🛣️', name: 'Prvý kilometer',
    desc: 'Ride 1 km in a single run',
    check: (run) => run.distance >= 1000,
  },
  {
    id: 'castle-crusher', icon: '🏰', name: 'Castle Crusher',
    desc: 'Reach the castle summit',
    check: (run) => !!run.summit,
  },
  {
    id: 'to-devin', icon: '🏛️', name: 'To Devín!',
    desc: 'Reach the Devín district',
    check: (run) => !!run.reachedDevin,
  },
  {
    id: 'double-loop', icon: '🔁', name: 'Double Loop',
    desc: 'Complete a full loop of Bratislava',
    check: (run) => (run.laps || 0) >= 1,
  },
  {
    id: 'combo-x8', icon: '🔥', name: 'Untouchable',
    desc: 'Reach the x8 combo multiplier',
    check: (run) => run.bestCombo >= 8,
  },
  {
    id: 'chain-5', icon: '🎪', name: 'Trick Master',
    desc: 'Land a 5-trick chain',
    check: (run) => (run.bestChain || 0) >= 5,
  },
  {
    id: 'close-shave', icon: '😅', name: 'Close Shave',
    desc: '50 near-misses lifetime',
    check: (run, stats) => stats.nearMisses >= 50,
  },
  {
    id: 'tram-dodger', icon: '🚋', name: 'Tram Dodger',
    desc: '10 tram near-misses in one run',
    check: (run) => (run.tramNearMisses || 0) >= 10,
  },
  {
    id: 'night-rider', icon: '🌙', name: 'Night Rider',
    desc: 'Score 2 000 points while riding at night',
    check: (run) => (run.nightScore || 0) >= 2000,
  },
  {
    id: 'haluska-hero', icon: '🍽️', name: 'Haluška Hero',
    desc: 'Eat 25 bryndzové halušky lifetime',
    check: (run, stats) => stats.halusky >= 25,
  },
  {
    id: 'stotka', icon: '💯', name: 'Stotka',
    desc: 'Ride 100 km lifetime',
    check: (run, stats) => stats.totalDistance >= 100000,
  },
  {
    id: 'speed-demon', icon: '💨', name: 'Speed Demon',
    desc: 'Hit 55 km/h',
    check: (run) => run.topSpeed >= 55,
  },
  {
    id: 'photographer', icon: '📸', name: 'Photographer',
    desc: 'Photograph 3 landmarks lifetime',
    check: (run, stats) => (stats.photos || 0) >= 3,
  },
  {
    id: 'magnet-collector', icon: '🧲', name: 'Magnet Collector',
    desc: 'Collect 100 fridge magnets lifetime',
    check: (run, stats) => stats.totalMagnetsEarned >= 100,
  },
  {
    id: 'daily-devotion', icon: '📅', name: 'Daily Devotion',
    desc: 'Play the daily challenge 3 days in a row',
    check: (run, stats, store) => {
      if (!store) return false;
      const daily = store.data.daily || {};
      const key = (d) => d.toISOString().slice(0, 10);
      const today = new Date();
      let streak = 0;
      const d = new Date(today);
      if (!daily[key(d)]) d.setDate(d.getDate() - 1);
      while (daily[key(d)]) { streak++; d.setDate(d.getDate() - 1); if (streak > 400) break; }
      return streak >= 3;
    },
  },
  {
    id: 'survivor', icon: '🩹', name: 'Survivor',
    desc: 'End a ride voluntarily with under 5% condition',
    check: (run) => run.reason === 'quit' && run.conditionLeft > 0 && run.conditionLeft <= 5,
  },
  {
    id: 'ghost-buster', icon: '👻', name: 'Ghost Buster',
    desc: 'Beat your own best-run ghost',
    check: (run) => !!run.ghostBeaten,
  },
];

export function getAchievement(id) {
  return ACHIEVEMENTS.find((a) => a.id === id);
}
