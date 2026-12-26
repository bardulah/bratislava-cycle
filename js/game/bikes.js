// Bike definitions — garage progression. Pure data, node-testable.

export const BIKES = [
  {
    id: 'city',
    name: 'Mestský bajk',
    nameEn: 'City Bike',
    desc: 'The trusty basket bike. Balanced, forgiving, unmistakably Bratislava.',
    price: 0,
    unlockKm: 0,
    stats: { topSpeed: 1.0, accel: 1.0, grip: 1.0, hop: 1.0, boost: 1.0, durability: 1.0 },
    blurb: ['Top speed', '3/5', 'Handling', '4/5', 'Toughness', '3/5'],
  },
  {
    id: 'road',
    name: 'Cestný špeciál',
    nameEn: 'Road Bike',
    desc: 'Light and fast for the embankment straights — but every pothole hurts.',
    price: 600,
    unlockKm: 0,
    stats: { topSpeed: 1.18, accel: 1.15, grip: 0.88, hop: 0.9, boost: 1.0, durability: 0.72 },
    blurb: ['Top speed', '5/5', 'Handling', '3/5', 'Toughness', '2/5'],
  },
  {
    id: 'ebike',
    name: 'E-bajk',
    nameEn: 'E-Bike',
    desc: 'Battery assist recharges your boost fast. Heavy in the corners.',
    price: 1200,
    unlockKm: 0,
    stats: { topSpeed: 1.05, accel: 1.0, grip: 0.95, hop: 0.85, boost: 1.6, durability: 1.15 },
    blurb: ['Top speed', '3/5', 'Boost', '5/5', 'Toughness', '4/5'],
  },
  {
    id: 'bmx',
    name: 'BMX',
    nameEn: 'BMX',
    desc: 'Built for hops and wheelies. Slow on top end, unbeatable in the Old Town.',
    price: 2000,
    unlockKm: 0,
    stats: { topSpeed: 0.88, accel: 1.25, grip: 1.05, hop: 1.45, boost: 1.1, durability: 1.0 },
    blurb: ['Top speed', '2/5', 'Tricks', '5/5', 'Toughness', '3/5'],
  },
  {
    id: 'legend',
    name: 'Tatra Legend',
    nameEn: 'Tatra Legend',
    desc: 'A golden machine named after the mountains. Earned, never bought… mostly.',
    price: 5000,
    unlockKm: 50, // also unlocks free at 50 km lifetime
    stats: { topSpeed: 1.12, accel: 1.1, grip: 1.12, hop: 1.15, boost: 1.3, durability: 1.25 },
    blurb: ['Top speed', '4/5', 'Handling', '5/5', 'Toughness', '5/5'],
  },
];

export function getBike(id) {
  return BIKES.find((b) => b.id === id) || BIKES[0];
}
