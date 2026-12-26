// Bratislava districts — geometry, palettes, props, obstacle mixes.
// 1 segment = 1 meter (SEG_LEN = UNITS_PER_M = 200), so lengthM == segment count.
// Pure data + geometry calls — node-testable (no DOM).

import { weightedPick } from '../core/utils.js';

// Lane centers in world units (road half-width = 950, 3 lanes)
export const LANE_OFFSETS = [-640, 0, 640];

export const DISTRICTS = [
  // ------------------------------------------------------------ 1. OLD TOWN
  {
    id: 'old-town',
    nameSk: 'Staré Mesto',
    nameEn: 'Old Town',
    lengthM: 900,
    surface: 'cobble',
    windFactor: 0.2,
    waterLeft: false,
    waterRight: false,
    palette: {
      road: '#5a5148', roadDark: '#524a42',
      rumble: '#8d8073', rumbleDark: '#7d7064',
      lane: '#8a7d6f',
      ground: '#8f8471', groundDark: '#847a68',
      cobble: true,
    },
    geometry(road) {
      road.addStraight(40);
      road.addRoad(15, 25, 15, 3, 0);
      road.addRoad(15, 25, 15, -3, 0);
      road.addRoad(15, 25, 15, 4, 2);
      road.addRoad(15, 25, 15, -4, -2);
      road.addStraight(40);
      road.addRoad(20, 30, 20, 2.5, 3);
      road.addRoad(20, 30, 20, -2.5, -3);
      road.addStraight(60);
      road.addRoad(15, 20, 15, 5, 0);
      road.addRoad(15, 20, 15, -5, 0);
      road.addRoad(15, 20, 15, 3, 1);
      road.addRoad(15, 20, 15, -3, -1);
      road.addStraight(50);
      road.addRoad(25, 50, 25, 1.5, 0);
      road.addStraight(50);
      // 40+55*4+40+70*2+60+50*4+50+100+50 = 900
    },
    landmarks: [
      { atM: 120, sprite: 'michaels-gate', offset: -2600 },
      { atM: 260, sprite: 'fountain', offset: 1500 },
      { atM: 330, sprite: 'town-hall', offset: 2500 },
      { atM: 430, sprite: 'cumil', offset: 1450 },
      { atM: 540, sprite: 'cathedral', offset: -3200 },
      { atM: 700, sprite: 'blue-church', offset: 2900 },
      { atM: 820, sprite: 'flag', offset: -1600 },
    ],
    roadside: [
      { sprite: 'lamp', offset: 1500, everyM: 28, side: 'alternate' },
      { sprite: 'facade-1', offset: 4550, everyM: 30, side: 'left' },
      { sprite: 'facade-2', offset: 4550, everyM: 30, side: 'right' },
      { sprite: 'tree-round', offset: 2100, chance: 0.03 },
      { sprite: 'bench', offset: 1700, chance: 0.02 },
      { sprite: 'bush', offset: 1900, chance: 0.03 },
      { sprite: 'billboard-kofola', offset: -3400, chance: 0.004 },
      { sprite: 'billboard-bryndza', offset: 3600, chance: 0.004 },
      { sprite: 'tram-stop', offset: 1600, everyM: 220, side: 'right' },
    ],
    statics: [
      { type: 'pothole', chance: 0.022, offsetMin: -800, offsetMax: 800 },
      { type: 'manhole', chance: 0.008, offsetMin: -750, offsetMax: 750 },
      { type: 'rails', chance: 0.005 },
      { type: 'car-parked', chance: 0.010, offsetMin: -700, offsetMax: 700 },
      { type: 'cone', chance: 0.004, offsetMin: -850, offsetMax: 850 },
      { type: 'ped-standing', chance: 0.012, offsetMin: -900, offsetMax: 900 },
      { type: 'barrier', chance: 0.003, offsetMin: -650, offsetMax: 650 },
    ],
    dynamics: { car: 3, tram: 2, 'ped-tourist': 3, 'ped-local': 2, 'ped-woman': 1, scooter: 1, dog: 0.5 },
    pickups: { halusky: 3, magnet: 2, slivovica: 0.6 },
    pickupEveryM: 90,
  },

  // ------------------------------------------------------------ 2. EMBANKMENT
  {
    id: 'embankment',
    nameSk: 'Nábrežie',
    nameEn: 'Danube Embankment',
    lengthM: 1100,
    surface: 'asphalt',
    windFactor: 1.0,
    waterLeft: true,
    waterRight: false,
    palette: {
      road: '#4a4f55', roadDark: '#43474d',
      rumble: '#e8e8e8', rumbleDark: '#c0392b',
      lane: '#f0f0f0',
      ground: '#3d7a3a', groundDark: '#356b32',
      cobble: false,
    },
    geometry(road) {
      road.addStraight(150);
      road.addRoad(40, 80, 40, 2, 0);
      road.addStraight(100);
      road.addRoad(40, 80, 40, -2, 0);
      road.addStraight(80);
      road.addRoad(30, 60, 30, 3, 2);
      road.addRoad(30, 60, 30, -3, -2);
      road.addStraight(210);
      // 150+160+100+160+80+120+120+210 = 1100
    },
    landmarks: [
      { atM: 150, sprite: 'eurovelo', offset: 1600 },
      { atM: 380, sprite: 'eurovea', offset: 5200 },
      { atM: 620, sprite: 'billboard-dpb', offset: -3600 },
      { atM: 820, sprite: 'ufo-bridge', offset: -9500 },
      { atM: 1000, sprite: 'eurovelo', offset: 1600 },
    ],
    roadside: [
      { sprite: 'lamp', offset: 1500, everyM: 32, side: 'right' },
      { sprite: 'tree-poplar', offset: -1900, chance: 0.05 },
      { sprite: 'bench', offset: 1700, chance: 0.025 },
      { sprite: 'bush', offset: -1700, chance: 0.04 },
      { sprite: 'flag', offset: 1800, everyM: 260, side: 'right' },
    ],
    statics: [
      { type: 'pothole', chance: 0.008, offsetMin: -800, offsetMax: 800 },
      { type: 'cone', chance: 0.003, offsetMin: -850, offsetMax: 850 },
      { type: 'car-parked', chance: 0.004, offsetMin: -700, offsetMax: 700 },
      { type: 'barrier', chance: 0.002, offsetMin: -650, offsetMax: 650 },
    ],
    dynamics: { car: 2, jogger: 3, 'ped-woman': 1, scooter: 2, dog: 1 },
    pickups: { halusky: 2, magnet: 3, slivovica: 0.8 },
    pickupEveryM: 110,
  },

  // ------------------------------------------------------------ 3. PETRŽALKA
  {
    id: 'petrzalka',
    nameSk: 'Petržalka',
    nameEn: 'Petržalka & Sad Janka Kráľa',
    lengthM: 1300,
    surface: 'asphalt',
    windFactor: 0.7,
    waterLeft: false,
    waterRight: true,
    palette: {
      road: '#50555c', roadDark: '#484d54',
      rumble: '#dcdcdc', rumbleDark: '#b0b0b0',
      lane: '#e8e8e8',
      ground: '#9a9a92', groundDark: '#8a8a82',
      cobble: false,
    },
    geometry(road) {
      road.addStraight(200);
      road.addRoad(30, 60, 30, 2.5, 0);
      road.addStraight(180);
      road.addRoad(30, 60, 30, -2.5, 0);
      road.addStraight(150);
      road.addRoad(20, 40, 20, 4, 0);
      road.addRoad(20, 40, 20, -4, 0);
      road.addStraight(170);
      road.addRoad(40, 60, 40, 1.5, 0);
      road.addStraight(60);
      // 200+120+180+120+150+80+80+170+140+60 = 1300
    },
    landmarks: [
      { atM: 100, sprite: 'panelak-a', offset: -7000 },
      { atM: 220, sprite: 'panelak-b', offset: 7500 },
      { atM: 350, sprite: 'panelak-c', offset: -7200 },
      // park section ~550–900m: Sad Janka Kráľa
      { atM: 600, sprite: 'fountain', offset: -2000 },
      { atM: 700, sprite: 'flag', offset: 2200 },
      { atM: 950, sprite: 'panelak-a', offset: 7000 },
      { atM: 1100, sprite: 'panelak-b', offset: -7400 },
    ],
    roadside: [
      { sprite: 'lamp', offset: 1500, everyM: 30, side: 'alternate' },
      { sprite: 'tram-stop', offset: -1600, everyM: 280, side: 'left' },
      { sprite: 'tree-round', offset: 2000, chance: 0.10, fromM: 500, toM: 950 }, // park trees
      { sprite: 'tree-round', offset: -2000, chance: 0.10, fromM: 500, toM: 950 },
      { sprite: 'bench', offset: 1700, chance: 0.05, fromM: 500, toM: 950 },
      { sprite: 'bush', offset: -1800, chance: 0.06, fromM: 500, toM: 950 },
      { sprite: 'tree-poplar', offset: 2200, chance: 0.02, fromM: 0, toM: 500 },
      { sprite: 'billboard-dpb', offset: 3800, chance: 0.005, fromM: 0, toM: 500 },
    ],
    statics: [
      { type: 'pothole', chance: 0.015, offsetMin: -800, offsetMax: 800 },
      { type: 'manhole', chance: 0.010, offsetMin: -750, offsetMax: 750 },
      { type: 'rails', chance: 0.006 },
      { type: 'cone', chance: 0.005, offsetMin: -850, offsetMax: 850 },
      { type: 'barrier', chance: 0.004, offsetMin: -650, offsetMax: 650 },
      { type: 'car-parked', chance: 0.008, offsetMin: -700, offsetMax: 700 },
      { type: 'duck-crossing', chance: 0.004, fromM: 500, toM: 950 },
    ],
    dynamics: { car: 3, tram: 3, scooter: 3, 'ped-local': 2, jogger: 2, dog: 1, duck: 1 },
    pickups: { halusky: 3, magnet: 2, slivovica: 0.7 },
    pickupEveryM: 100,
  },

  // ------------------------------------------------------------ 4. CASTLE HILL
  {
    id: 'castle-hill',
    nameSk: 'Hradný vrch',
    nameEn: 'Castle Hill Climb',
    lengthM: 900,
    surface: 'cobble',
    windFactor: 0.5,
    waterLeft: false,
    waterRight: false,
    palette: {
      road: '#4e463d', roadDark: '#463f37',
      rumble: '#6e6459', rumbleDark: '#635a50',
      lane: '#7a6f60',
      ground: '#2e5e2e', groundDark: '#275227',
      cobble: true,
    },
    geometry(road) {
      road.addStraight(40);
      road.addRoad(25, 50, 25, 3, 10);
      road.addRoad(25, 50, 25, -3, 10);
      road.addRoad(25, 50, 25, 4, 12);
      road.addRoad(25, 50, 25, -4, 12);
      road.addStraight(20); // summit
      road.addRoad(25, 50, 25, 3, -11);
      road.addRoad(25, 50, 25, -3, -11);
      road.addRoad(25, 50, 25, 2, -11);
      road.addRoad(25, 50, 25, -2, -11);
      road.addStraight(40);
      // 40+100*8+20+40 = 900; net elevation 0
    },
    summitAtM: 440, // big bonus + castle view here
    landmarks: [
      { atM: 150, sprite: 'slavin', offset: 4200 },
      { atM: 300, sprite: 'kamzik', offset: -5200 },
      { atM: 440, sprite: 'castle', offset: -8500 },
      { atM: 440, sprite: 'flag', offset: 1700 },
      { atM: 600, sprite: 'cathedral', offset: 3600 },
    ],
    roadside: [
      { sprite: 'tree-pine', offset: 2000, chance: 0.14 },
      { sprite: 'tree-pine', offset: -2000, chance: 0.14 },
      { sprite: 'tree-round', offset: 2600, chance: 0.06 },
      { sprite: 'bush', offset: -1800, chance: 0.08 },
      { sprite: 'lamp', offset: 1500, everyM: 40, side: 'alternate' },
      { sprite: 'bench', offset: 1700, chance: 0.02 },
    ],
    statics: [
      { type: 'pothole', chance: 0.030, offsetMin: -800, offsetMax: 800 },
      { type: 'manhole', chance: 0.005, offsetMin: -750, offsetMax: 750 },
      { type: 'cone', chance: 0.005, offsetMin: -850, offsetMax: 850 },
      { type: 'barrier', chance: 0.004, offsetMin: -650, offsetMax: 650 },
      { type: 'ped-standing', chance: 0.008, offsetMin: -900, offsetMax: 900 },
    ],
    dynamics: { 'ped-tourist': 3, 'ped-local': 1, car: 1, dog: 1 },
    pickups: { halusky: 4, magnet: 2, slivovica: 0.5 },
    pickupEveryM: 80,
  },

  // ------------------------------------------------------------ 5. DEVÍN
  {
    id: 'devin',
    nameSk: 'Devín',
    nameEn: 'Devín & the Confluence',
    lengthM: 1400,
    surface: 'asphalt',
    windFactor: 0.8,
    waterLeft: true,
    waterRight: false,
    waterBothAfterM: 1000,
    palette: {
      road: '#4d5257', roadDark: '#464a4f',
      rumble: '#e8e8e8', rumbleDark: '#c0392b',
      lane: '#f0f0f0',
      ground: '#3d7a3a', groundDark: '#356b32',
      cobble: false,
    },
    geometry(road) {
      road.addStraight(200);
      road.addRoad(50, 100, 50, 1.5, -2);
      road.addStraight(150);
      road.addRoad(50, 100, 50, -1.5, 0);
      road.addStraight(200);
      road.addRoad(40, 80, 40, 2, 2);
      road.addStraight(290);
      // 200+200+150+200+200+160+290 = 1400
    },
    landmarks: [
      { atM: 120, sprite: 'eurovelo', offset: 1600 },
      { atM: 400, sprite: 'eurovelo', offset: -1600 },
      { atM: 680, sprite: 'danubiana', offset: 8500 },
      { atM: 900, sprite: 'eurovelo', offset: 1600 },
      { atM: 1150, sprite: 'devin', offset: -7500 },
      { atM: 1300, sprite: 'flag', offset: 1800 },
    ],
    roadside: [
      { sprite: 'lamp', offset: 1500, everyM: 36, side: 'right' },
      { sprite: 'tree-poplar', offset: -2000, chance: 0.06 },
      { sprite: 'tree-round', offset: 2100, chance: 0.05 },
      { sprite: 'bush', offset: -1800, chance: 0.05 },
      { sprite: 'bench', offset: 1700, chance: 0.02 },
      { sprite: 'billboard-kofola', offset: 3600, chance: 0.004, fromM: 0, toM: 400 },
    ],
    statics: [
      { type: 'pothole', chance: 0.006, offsetMin: -800, offsetMax: 800 },
      { type: 'cone', chance: 0.002, offsetMin: -850, offsetMax: 850 },
      { type: 'barrier', chance: 0.002, offsetMin: -650, offsetMax: 650 },
      { type: 'dog-crossing', chance: 0.003 },
    ],
    dynamics: { car: 2, jogger: 2, scooter: 1, dog: 1, 'ped-woman': 1 },
    pickups: { halusky: 2, magnet: 3, slivovica: 1 },
    pickupEveryM: 120,
  },
];

export const TOTAL_LOOP_M = DISTRICTS.reduce((s, d) => s + d.lengthM, 0);

/** District index for a distance along the loop (meters, wrapped). */
export function districtIndexAt(loopM) {
  let m = ((loopM % TOTAL_LOOP_M) + TOTAL_LOOP_M) % TOTAL_LOOP_M;
  for (let i = 0; i < DISTRICTS.length; i++) {
    if (m < DISTRICTS[i].lengthM) return i;
    m -= DISTRICTS[i].lengthM;
  }
  return 0;
}

/** Distance within the district (meters) for a loop position. */
export function districtLocalM(loopM) {
  let m = ((loopM % TOTAL_LOOP_M) + TOTAL_LOOP_M) % TOTAL_LOOP_M;
  for (const d of DISTRICTS) {
    if (m < d.lengthM) return m;
    m -= d.lengthM;
  }
  return 0;
}

/** Weighted random dynamic obstacle type for a district. */
export function pickDynamic(rng, district) {
  return weightedPick(() => rng.next(), Object.entries(district.dynamics));
}

/** Weighted random pickup type for a district. */
export function pickPickup(rng, district) {
  return weightedPick(() => rng.next(), Object.entries(district.pickups));
}
