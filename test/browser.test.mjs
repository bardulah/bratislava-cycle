// End-to-end browser test: boots the real game inside jsdom + node-canvas,
// clicks through the UI, runs real frames, and verifies rendering output.
// Run with: node test/browser.test.mjs

import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SEG_LEN } from '../js/render/road.js';
import { LANDMARK_NAMES } from '../js/game/state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { failed++; console.error(`FAIL  ${name}\n      ${e.message}`); }
}
async function testAsync(name, fn) {
  try { await fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { failed++; console.error(`FAIL  ${name}\n      ${e.message}`); }
}

const errors = [];
const dom = new JSDOM(html, {
  url: 'http://localhost/',
  pretendToBeVisual: true,
  runScripts: 'outside-only',
});
const { window } = dom;

// ---- globals the game expects ----
global.window = window;
global.document = window.document;
global.localStorage = window.localStorage;
// NOTE: keep Node's own global.performance — jsdom's delegates to it and
// overriding creates infinite recursion.
global.requestAnimationFrame = window.requestAnimationFrame.bind(window);
global.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
global.devicePixelRatio = 1;
window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
window.addEventListener('error', (e) => errors.push(e.message));

// jsdom innerWidth/innerHeight for canvas fallback sizing
Object.defineProperty(window, 'innerWidth', { value: 1280, writable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, writable: true });

console.log('\n== boot ==');
await testAsync('main.js boots without errors', async () => {
  await import(pathToFileURL(path.join(root, 'js', 'main.js')).href);
  // boot has an async loading sequence (~600 ms)
  await new Promise((r) => setTimeout(r, 1200));
  if (errors.length) throw new Error('window errors: ' + errors.join(' | '));
  if (!window.__bajk) throw new Error('window.__bajk not exposed — boot did not complete');
});

const { game, renderer, store } = window.__bajk || {};

await testAsync('sprites built (all procedural art executed)', () => {
  if (!renderer) throw new Error('no renderer');
  const n = renderer.sprites.size;
  if (n < 40) throw new Error(`only ${n} sprites built`);
  // every sprite canvas must have non-zero size
  for (const [name, def] of renderer.sprites) {
    if (!def.canvas.width || !def.canvas.height) throw new Error(`sprite ${name} has zero size`);
  }
});

await testAsync('menu screen visible after boot', () => {
  const menu = window.document.getElementById('screen-menu');
  if (menu.classList.contains('hidden')) throw new Error('menu hidden');
  if (game.state !== 'menu') throw new Error('state ' + game.state);
});

await testAsync('attract mode advances the world', async () => {
  const z0 = game.player.cameraZ;
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline && game.player.cameraZ <= z0) {
    await new Promise((r) => setTimeout(r, 100));
  }
  if (game.player.cameraZ <= z0) throw new Error('demo camera not advancing');
});

await testAsync('renderer produces a non-blank frame (menu)', () => {
  renderer.render(game);
  const canvas = window.document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const colors = new Set();
  for (let i = 0; i < img.data.length; i += 4 * 97) {
    colors.add((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
  }
  if (colors.size < 50) throw new Error(`frame looks blank: only ${colors.size} distinct colors`);
});

await testAsync('garage renders bike thumbnails', () => {
  window.document.getElementById('btn-garage').click();
  const items = window.document.querySelectorAll('#garage-list .garage-item');
  if (items.length !== 5) throw new Error(`expected 5 bikes, got ${items.length}`);
  const canvases = window.document.querySelectorAll('#garage-list canvas');
  if (canvases.length !== 5) throw new Error('thumbnails missing');
  window.document.getElementById('btn-garage-back').click();
});

await testAsync('settings screen binds and persists', () => {
  window.document.getElementById('btn-settings').click();
  const slider = window.document.getElementById('set-master');
  slider.value = 42;
  slider.dispatchEvent(new window.Event('input'));
  if (store.settings.master !== 42) throw new Error('setting not persisted');
  window.document.getElementById('btn-settings-back').click();
});

await testAsync('starting a run switches to riding + HUD', async () => {
  window.document.getElementById('btn-ride').click();
  await new Promise((r) => setTimeout(r, 100));
  if (game.state !== 'riding') throw new Error('state ' + game.state);
  const hud = window.document.getElementById('hud');
  if (hud.classList.contains('hidden')) throw new Error('HUD hidden while riding');
  const menu = window.document.getElementById('screen-menu');
  if (!menu.classList.contains('hidden')) throw new Error('menu still visible');
});

await testAsync('riding: real frames advance distance & score', async () => {
  const d0 = game.player.distanceM;
  const s0 = game.scoring.score;
  // hold sprint via synthetic keydown
  window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'ArrowUp' }));
  // poll up to 8 s (robust under load) for distance to advance
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline && game.player.distanceM <= d0 + 5) {
    await new Promise((r) => setTimeout(r, 100));
  }
  window.dispatchEvent(new window.KeyboardEvent('keyup', { code: 'ArrowUp' }));
  if (game.player.distanceM <= d0 + 5) throw new Error(`distance did not advance: ${d0} -> ${game.player.distanceM}`);
  if (game.scoring.score <= s0) throw new Error('score did not accumulate');
  if (errors.length) throw new Error('window errors: ' + errors.join(' | '));
});

await testAsync('HUD updates with live values', () => {
  const speed = window.document.getElementById('hud-speed').textContent;
  const score = window.document.getElementById('hud-score').textContent;
  if (!/^\d+$/.test(speed)) throw new Error('speed not numeric: ' + speed);
  if (score.replace(/\s/g, '') === '0') throw new Error('score still zero');
});

await testAsync('renderer produces a non-blank frame (riding)', () => {
  renderer.render(game);
  const canvas = window.document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const colors = new Set();
  let bright = 0;
  for (let i = 0; i < img.data.length; i += 4 * 53) {
    colors.add((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
    if (img.data[i] + img.data[i + 1] + img.data[i + 2] > 200) bright++;
  }
  if (colors.size < 80) throw new Error(`riding frame looks blank: ${colors.size} colors`);
  if (bright === 0) throw new Error('no bright pixels — sky not drawn?');
});

await testAsync('save a real screenshot PNG', () => {
  renderer.render(game);
  const canvas = window.document.getElementById('game-canvas');
  const dataUrl = canvas.toDataURL('image/png');
  const b64 = dataUrl.split(',')[1];
  fs.writeFileSync(path.join(root, 'screenshot.png'), Buffer.from(b64, 'base64'));
  const stat = fs.statSync(path.join(root, 'screenshot.png'));
  if (stat.size < 10000) throw new Error('screenshot suspiciously small: ' + stat.size);
});

await testAsync('pause via P key shows pause screen', async () => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'KeyP' }));
  await new Promise((r) => setTimeout(r, 150));
  if (game.state !== 'paused') throw new Error('state ' + game.state);
  const pause = window.document.getElementById('screen-pause');
  if (pause.classList.contains('hidden')) throw new Error('pause screen hidden');
  window.document.getElementById('btn-resume').click();
  await new Promise((r) => setTimeout(r, 150));
  if (game.state !== 'riding') throw new Error('did not resume: ' + game.state);
});

await testAsync('bell key rings without errors', async () => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'KeyB' }));
  await new Promise((r) => setTimeout(r, 100));
  if (errors.length) throw new Error('window errors: ' + errors.join(' | '));
});

await testAsync('hop and wheelie keys work', async () => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'Space' }));
  await new Promise((r) => setTimeout(r, 80));
  window.dispatchEvent(new window.KeyboardEvent('keyup', { code: 'Space' }));
  window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'ShiftLeft' }));
  await new Promise((r) => setTimeout(r, 400));
  window.dispatchEvent(new window.KeyboardEvent('keyup', { code: 'ShiftLeft' }));
  if (errors.length) throw new Error('window errors: ' + errors.join(' | '));
});

await testAsync('quit to results shows results screen with data', async () => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'KeyP' }));
  await new Promise((r) => setTimeout(r, 150));
  window.document.getElementById('btn-quit').click();
  await new Promise((r) => setTimeout(r, 200));
  if (game.state !== 'results') throw new Error('state ' + game.state);
  const results = window.document.getElementById('screen-results');
  if (results.classList.contains('hidden')) throw new Error('results hidden');
  const score = window.document.getElementById('res-score').textContent;
  if (!score || score === '0') throw new Error('results score empty: ' + score);
  const lb = window.document.querySelectorAll('#results-leaderboard .lb-row');
  if (lb.length === 0) throw new Error('leaderboard empty');
});

await testAsync('ride again starts a fresh run', async () => {
  window.document.getElementById('btn-ride-again').click();
  await new Promise((r) => setTimeout(r, 150));
  if (game.state !== 'riding') throw new Error('state ' + game.state);
  if (game.player.distanceM > 50) throw new Error('run did not reset');
});

await testAsync('back to menu works', async () => {
  game.endRun('quit');
  await new Promise((r) => setTimeout(r, 150));
  window.document.getElementById('btn-results-menu').click();
  await new Promise((r) => setTimeout(r, 150));
  if (game.state !== 'menu') throw new Error('state ' + game.state);
});

console.log('\n== 30x: settings & ghost ==');

await testAsync('reduce flashing setting binds and persists', async () => {
  window.document.getElementById('btn-settings').click();
  await new Promise((r) => setTimeout(r, 120));
  const cb = window.document.getElementById('set-reduceflash');
  cb.checked = true;
  cb.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 80));
  if (store.settings.reduceFlashing !== true) throw new Error('setting not persisted');
  window.document.getElementById('btn-settings-back').click();
  await new Promise((r) => setTimeout(r, 120));
  // restore default so later visual tests run with full effects
  store.setSetting('reduceFlashing', false);
});

await testAsync('ghost of the best run appears on the next ride', async () => {
  store.data.ghost = null; // clean slate
  window.document.getElementById('btn-ride').click();
  await new Promise((r) => setTimeout(r, 150));
  if (game.state !== 'riding') throw new Error('state ' + game.state);
  await new Promise((r) => setTimeout(r, 2500)); // ride ~2.5 s
  game.endRun('quit');
  await new Promise((r) => setTimeout(r, 150));
  if (!store.ghost || !store.ghost.samples || store.ghost.samples.length < 6) throw new Error('no ghost saved');
  window.document.getElementById('btn-results-menu').click();
  await new Promise((r) => setTimeout(r, 150));
  // second run: the ghost replays and the HUD gap appears
  window.document.getElementById('btn-ride').click();
  await new Promise((r) => setTimeout(r, 150));
  if (!game.ghostPlayer) throw new Error('ghost player not created');
  const deadline = Date.now() + 4000;
  let seen = false;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
    const el = window.document.getElementById('hud-ghost');
    if (!el.classList.contains('hidden')) { seen = true; break; }
  }
  if (!seen) throw new Error('ghost HUD never appeared');
  game.endRun('quit');
  await new Promise((r) => setTimeout(r, 150));
  window.document.getElementById('btn-results-menu').click();
  await new Promise((r) => setTimeout(r, 150));
  if (game.state !== 'menu') throw new Error('did not return to menu: ' + game.state);
});

console.log('\n== 5x UI ==');

await testAsync('garage upgrades panel renders and buys', async () => {
  const magnetsBefore = store.magnets;
  store.addMagnets(1000);
  window.document.getElementById('btn-garage').click();
  await new Promise((r) => setTimeout(r, 150));
  const rows = window.document.querySelectorAll('#garage-upgrades .upgrade-row');
  if (rows.length !== 3) throw new Error(`expected 3 upgrade rows, got ${rows.length}`);
  const btn = rows[0].querySelector('button');
  if (!btn || btn.disabled) throw new Error('buy button missing/disabled with 1000 magnets');
  btn.click();
  await new Promise((r) => setTimeout(r, 120));
  if (!store.data.upgrades.city || store.data.upgrades.city.speed !== 1) {
    throw new Error('upgrade not persisted: ' + JSON.stringify(store.data.upgrades));
  }
  if (store.magnets !== magnetsBefore + 850) throw new Error('magnets not deducted: ' + store.magnets);
  window.document.getElementById('btn-garage-back').click();
  await new Promise((r) => setTimeout(r, 120));
  store.data.upgrades = {}; // reset for later tests
  store.save();
});

await testAsync('time attack button starts TA mode with HUD clock', async () => {
  window.document.getElementById('btn-timeattack').click();
  await new Promise((r) => setTimeout(r, 200));
  if (game.state !== 'riding') throw new Error('state ' + game.state);
  if (game.mode !== 'timeattack') throw new Error('mode ' + game.mode);
  if (!game.ta) throw new Error('ta not created');
  const deadline = Date.now() + 3000;
  let seen = false;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
    const el = window.document.getElementById('hud-ta');
    if (!el.classList.contains('hidden')) { seen = true; break; }
  }
  if (!seen) throw new Error('TA HUD clock never appeared');
  game.endRun('quit');
  await new Promise((r) => setTimeout(r, 150));
  window.document.getElementById('btn-results-menu').click();
  await new Promise((r) => setTimeout(r, 150));
  if (game.state !== 'menu') throw new Error('did not return to menu: ' + game.state);
});

console.log('\n== achievements & gallery UI ==');

await testAsync('achievements screen renders all 17', async () => {
  store.data.achievements.length = 0; // clean slate
  window.document.getElementById('btn-achievements').click();
  await new Promise((r) => setTimeout(r, 120));
  const screen = window.document.getElementById('screen-achievements');
  if (screen.classList.contains('hidden')) throw new Error('achievements screen hidden');
  const items = window.document.querySelectorAll('#achievements-grid .achievement-item');
  if (items.length !== 17) throw new Error(`expected 17 items, got ${items.length}`);
  const progress = window.document.getElementById('achievements-progress').textContent;
  if (!progress.includes('0 / 17')) throw new Error('progress: ' + progress);
  window.document.getElementById('btn-achievements-back').click();
  await new Promise((r) => setTimeout(r, 120));
  if (game.state !== 'menu') throw new Error('did not return to menu: ' + game.state);
});

await testAsync('unlocked achievement highlights in grid and menu count', async () => {
  store.unlockAchievement('first-km');
  window.document.getElementById('btn-achievements').click();
  await new Promise((r) => setTimeout(r, 120));
  const unlocked = window.document.querySelectorAll('#achievements-grid .achievement-item.unlocked');
  if (unlocked.length !== 1) throw new Error(`expected 1 unlocked, got ${unlocked.length}`);
  window.document.getElementById('btn-achievements-back').click();
  await new Promise((r) => setTimeout(r, 120));
  const count = window.document.getElementById('achievements-count').textContent;
  if (count !== '1/17') throw new Error('menu count: ' + count);
});

await testAsync('gallery empty state, then renders photos', async () => {
  store.data.photos.length = 0;
  window.document.getElementById('btn-gallery').click();
  await new Promise((r) => setTimeout(r, 120));
  if (!window.document.querySelector('#gallery-grid .gallery-empty')) throw new Error('empty state missing');
  window.document.getElementById('btn-gallery-back').click();
  await new Promise((r) => setTimeout(r, 120));
  store.addPhoto({ name: 'Test Shot', url: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', date: new Date().toISOString() });
  window.document.getElementById('btn-gallery').click();
  await new Promise((r) => setTimeout(r, 120));
  const items = window.document.querySelectorAll('#gallery-grid .gallery-item');
  if (items.length !== 1) throw new Error(`expected 1 photo, got ${items.length}`);
  const img = window.document.querySelector('#gallery-grid .gallery-item img');
  if (!img || !img.src.startsWith('data:')) throw new Error('photo img missing');
  window.document.getElementById('btn-gallery-back').click();
  await new Promise((r) => setTimeout(r, 120));
  store.data.photos.length = 0; // reset for the e2e test
});

console.log('\n== photo mode e2e ==');

await testAsync('photo mode captures a landmark end-to-end', async () => {
  window.document.getElementById('btn-ride').click();
  await new Promise((r) => setTimeout(r, 150));
  if (game.state !== 'riding') throw new Error('state ' + game.state);

  // disable collisions so the teleport below cannot crash the run
  const origCollisions = game._collisions;
  game._collisions = () => {};
  game.player.condition = 100;

  // find the first photographable landmark and teleport ~20 segments before it
  const world = game.world;
  const n = world.segments.length;
  let targetIdx = -1;
  for (let i = 0; i < n; i++) {
    if (world.segments[i].sprites.some((sp) => sp.landmark && LANDMARK_NAMES[sp.name])) { targetIdx = i; break; }
  }
  if (targetIdx < 0) { game._collisions = origCollisions; throw new Error('no landmark sprite in world'); }
  const startIdx = world._segIndexAt(game.player.playerZ);
  const delta = (((targetIdx - 20 - startIdx) % n) + n) % n;
  game.player.cameraZ += delta * SEG_LEN;

  // poll (real rAF frames) until the photo target appears
  const deadline = Date.now() + 3000;
  while (!game.photoTarget && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
  }
  if (!game.photoTarget) { game._collisions = origCollisions; throw new Error('photo target never appeared'); }

  // HUD prompt should be visible while a target exists
  await new Promise((r) => setTimeout(r, 150));
  if (game.photoTarget) {
    const prompt = window.document.getElementById('hud-photo-prompt');
    if (prompt.classList.contains('hidden')) {
      game._collisions = origCollisions;
      throw new Error('photo prompt hidden despite target');
    }
  }

  // press C until photo mode engages (target can shift between frames)
  const dl2 = Date.now() + 3000;
  while (!game.photoMode && Date.now() < dl2) {
    if (game.photoTarget) {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'KeyC' }));
      window.dispatchEvent(new window.KeyboardEvent('keyup', { code: 'KeyC' }));
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  if (!game.photoMode) { game._collisions = origCollisions; throw new Error('photo mode never started'); }

  // capture fires ~0.8 s into photo mode; poll the store
  const dl3 = Date.now() + 5000;
  while (store.data.photos.length === 0 && Date.now() < dl3) {
    await new Promise((r) => setTimeout(r, 50));
  }
  game._collisions = origCollisions;
  if (store.data.photos.length === 0) throw new Error('no photo captured');
  const photo = store.data.photos[0];
  if (!photo.url.startsWith('data:image/jpeg')) throw new Error('unexpected photo url: ' + photo.url.slice(0, 40));
  if (!photo.name) throw new Error('photo missing name');
  if (game.runStats.photos < 1) throw new Error('runStats.photos not incremented');

  // the capture shows up in the gallery
  game.endRun('quit');
  await new Promise((r) => setTimeout(r, 150));
  window.document.getElementById('btn-results-menu').click();
  await new Promise((r) => setTimeout(r, 150));
  window.document.getElementById('btn-gallery').click();
  await new Promise((r) => setTimeout(r, 120));
  const items = window.document.querySelectorAll('#gallery-grid .gallery-item');
  if (items.length < 1) throw new Error('gallery does not show captured photo');
  window.document.getElementById('btn-gallery-back').click();
  await new Promise((r) => setTimeout(r, 120));
});

await testAsync('no window errors accumulated during whole session', () => {
  if (errors.length) throw new Error(errors.join(' | '));
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
