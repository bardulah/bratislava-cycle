// Screenshot tour: boots the game headlessly, teleports through all five
// districts (plus night & rain), and saves a PNG of each for review.
// Run with: node test/tour.mjs

import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const dom = new JSDOM(html, { url: 'http://localhost/', pretendToBeVisual: true, runScripts: 'outside-only' });
const { window } = dom;
global.window = window;
global.document = window.document;
global.localStorage = window.localStorage;
global.requestAnimationFrame = window.requestAnimationFrame.bind(window);
global.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
Object.defineProperty(window, 'innerWidth', { value: 1280, writable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, writable: true });

await import(pathToFileURL(path.join(root, 'js', 'main.js')).href);
await new Promise((r) => setTimeout(r, 1200));

const { game, renderer } = window.__bajk;
const { DISTRICTS } = await import(pathToFileURL(path.join(root, 'js', 'game', 'districts.js')).href);
const { UNITS_PER_M } = await import(pathToFileURL(path.join(root, 'js', 'render', 'road.js')).href);

game.startRun(false);
// stop the loop from advancing while we pose shots
game.state = 'paused';

const outDir = path.join(root, 'tour');
fs.mkdirSync(outDir, { recursive: true });

function shot(name, pose) {
  // step a few live frames so particles (rain, dust) exist in the shot;
  // collisions disabled so no damage flash / crash pose pollutes the shot
  game.particles.clear();
  // reset transient overlays so shots don't pollute each other
  game.photoMode = null;
  game.photoFlash = 0;
  game.photoRequest = null;
  game.lightningFlash = 0;
  game.weather.flash = 0;
  game.ghostPlayer = null;
  game.ghostState = null;
  game.rainbowT = 0;
  game.player.condition = 100;
  game.player.boostingT = 0;
  game.state = 'riding';
  const realCollisions = game._collisions;
  game._collisions = () => {};
  for (let i = 0; i < 24; i++) {
    game.player.speed = 2200;
    game.update(1 / 60);
  }
  game._collisions = realCollisions;
  game.player.invulnT = 0;
  game.player.crashT = 0;
  game.state = 'paused';
  if (pose) pose(); // last-moment state for overlays (flash, vignette…)
  renderer.render(game);
  const canvas = window.document.getElementById('game-canvas');
  const b64 = canvas.toDataURL('image/png').split(',')[1];
  fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(b64, 'base64'));
  console.log('saved tour/' + name + '.png');
}

let acc = 0;
for (const d of DISTRICTS) {
  // pose mid-district, moving at speed
  game.player.cameraZ = (acc + d.lengthM * 0.45) * UNITS_PER_M;
  game.player.speed = 2200;
  game.player.playerX = 0.1;
  game.player.pedalPhase = 1.2;
  game.weather.dayTime = 10.5;
  game.weather.type = 'clear';
  game.weather.intensity = 0;
  game.weather.targetIntensity = 0;
  game.world.update(0.016, game.player.cameraZ, 0.4, {});
  game.world.setLap(0);
  shot(d.id);
  acc += d.lengthM;
}

// night shot on the embankment
game.player.cameraZ = (DISTRICTS[0].lengthM + 400) * UNITS_PER_M;
game.weather.dayTime = 22.5;
shot('night-embankment');

// rain shot in petrzalka
game.player.cameraZ = (DISTRICTS[0].lengthM + DISTRICTS[1].lengthM + 600) * UNITS_PER_M;
game.weather.dayTime = 14;
game.weather.type = 'rain';
game.weather.intensity = 0.9;
game.weather.targetIntensity = 0.9;
shot('rain-petrzalka');

// fog shot on devin approach
game.player.cameraZ = (DISTRICTS[0].lengthM + DISTRICTS[1].lengthM + DISTRICTS[2].lengthM + DISTRICTS[3].lengthM + 900) * UNITS_PER_M;
game.weather.type = 'fog';
game.weather.intensity = 0.85;
game.weather.targetIntensity = 0.85;
game.weather.dayTime = 7.5;
shot('fog-devin');

// lightning shot: heavy rain in petrzalka with the flash at full strength
game.player.cameraZ = (DISTRICTS[0].lengthM + DISTRICTS[1].lengthM + 600) * UNITS_PER_M;
game.weather.dayTime = 14;
game.weather.type = 'rain';
game.weather.intensity = 0.9;
game.weather.targetIntensity = 0.9;
shot('lightning-petrzalka', () => {
  game.lightningFlash = 0.6; // mid-decay so the scene stays readable
  game.lightningSeed = 424242; // deterministic bolt for the screenshot
  game.weather.flash = 0.6;
});

// ghost racer hologram on the embankment
game.player.cameraZ = (DISTRICTS[0].lengthM + 500) * UNITS_PER_M;
game.weather.type = 'clear';
game.weather.intensity = 0;
game.weather.targetIntensity = 0;
game.weather.dayTime = 11;
shot('ghost-ahead', () => {
  game.state = 'riding'; // ghost only draws while riding
  game.ghostPlayer = { duration: 99 };
  game.ghostBikeId = 'city';
  game.ghostState = { z: game.player.distanceM + 12, x: -0.35, speed01: 0.8, done: false };
});

// rainbow after rain on the devin approach
game.player.cameraZ = (DISTRICTS[0].lengthM + DISTRICTS[1].lengthM + DISTRICTS[2].lengthM + DISTRICTS[3].lengthM + 700) * UNITS_PER_M;
game.weather.dayTime = 17.5;
shot('rainbow-devin', () => {
  game.rainbowT = 4;
});

// photo mode viewfinder at the castle
game.player.cameraZ = (DISTRICTS[0].lengthM + DISTRICTS[1].lengthM + DISTRICTS[2].lengthM + 300) * UNITS_PER_M;
game.weather.type = 'clear';
game.weather.intensity = 0;
game.weather.targetIntensity = 0;
game.weather.dayTime = 16;
shot('photo-mode-castle', () => {
  game.photoMode = { t: 1.2, name: 'Bratislava Castle', key: 'tour', captured: false };
});

// critical condition vignette + boost zoom punch on the embankment
game.player.cameraZ = (DISTRICTS[0].lengthM + 500) * UNITS_PER_M;
game.weather.dayTime = 18;
shot('critical-boost', () => {
  game.state = 'riding'; // vignette only draws while riding
  game.player.condition = 12;
  game.player.boostingT = 1;
});

console.log('tour complete');
process.exit(0);
