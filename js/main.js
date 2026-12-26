// BAJK — Bratislava Cycle Rush — bootstrap & wiring.

import { Store } from './core/storage.js';
import { Input } from './core/input.js';
import { AudioEngine } from './core/audio.js';
import { GameLoop } from './core/loop.js';
import { buildSprites } from './render/sprites.js';
import { Renderer } from './render/renderer.js';
import { Game } from './game/state.js';
import { Hud } from './ui/hud.js';
import { Screens } from './ui/screens.js';
import { applyFilter, getFilter } from './render/photo-fx.js';

const LOADING_STEPS = [
  'Inflating tyres…',
  'Waking Čumil…',
  'Polishing the UFO bridge…',
  'Tuning tram bells…',
  'Packing bryndzové halušky…',
  'Checking the Danube water level…',
];

async function boot() {
  const canvas = document.getElementById('game-canvas');
  const store = new Store();
  const audio = new AudioEngine();
  const input = new Input();
  input.attach(window);

  // Declared early: screen/game callbacks fire during construction.
  let game = null;
  let loop = null;

  const screens = new Screens({
    store,
    audio,
    callbacks: {
      onStartRun: (daily, mode) => { game && game.startRun(daily, mode); },
      onResume: () => { loop && loop.setPaused(false); game && game.resume(); },
      onQuit: () => { loop && loop.setPaused(false); game && game.endRun('quit'); },
      onMenu: () => { game && game.toMenu(); },
      onSettingsChanged: () => { game && game.applySettings(); },
    },
  });

  // ---- loading sequence (lets the loading bar animate while we build) ----
  let sprites = null;
  for (let i = 0; i < LOADING_STEPS.length; i++) {
    screens.setLoading((i / LOADING_STEPS.length) * 100, LOADING_STEPS[i]);
    await new Promise((r) => setTimeout(r, 90));
    if (i === 1) {
      sprites = buildSprites(); // the heavy lift
    }
  }
  screens.setLoading(100, 'Ideme!');

  const renderer = new Renderer(canvas, sprites);
  renderer.setQuality(store.settings.quality === 'low' ? 'low' : 'high');

  const hud = new Hud();

  // ---- touch controls (before Game: its constructor fires callbacks) ----
  const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  const touchRoot = document.getElementById('touch-controls');
  function showTouch(v) {
    touchRoot.classList.toggle('hidden', !(v && isTouch && game && game.state === 'riding'));
  }
  if (isTouch) {
    input.bindTouchButton(document.getElementById('touch-left-btn'), 'left');
    input.bindTouchButton(document.getElementById('touch-right-btn'), 'right');
    input.bindTouchButton(document.getElementById('touch-hop-btn'), 'hop');
    input.bindTouchButton(document.getElementById('touch-sprint-btn'), 'sprint');
    input.bindTouchButton(document.getElementById('touch-wheelie-btn'), 'wheelie');
    input.bindTouchButton(document.getElementById('touch-bell-btn'), 'bell');
    input.bindTouchButton(document.getElementById('touch-brake-btn'), 'brake');
  }

  game = new Game({
    store,
    audio,
    input,
    sprites,
    renderer,
    callbacks: {
      onHud: (s) => hud.update(s),
      onToast: (text) => hud.toast(text),
      onDistrict: (d, announce) => hud.districtBanner(d, announce),
      onStateChange: (state) => {
        switch (state) {
          case 'menu':
            hud.show(false);
            showTouch(false);
            screens.show('menu');
            if (loop) loop.setPaused(false);
            break;
          case 'riding':
            hud.reset();
            hud.show(true);
            screens.hideAll();
            showTouch(true);
            if (loop) loop.setPaused(false);
            break;
          case 'paused':
            screens.showPause(game.hudState());
            showTouch(false);
            if (loop) loop.setPaused(true);
            break;
          case 'results':
            hud.show(false);
            showTouch(false);
            if (loop) loop.setPaused(false);
            break;
        }
      },
      onResults: (result) => screens.showResults(result),
      onAchievement: (a) => hud.achievementToast(a),
    },
  });

  // Offscreen canvas for photo-mode captures (downscaled JPEG for storage).
  const photoCanvas = document.createElement('canvas');
  photoCanvas.width = 480;
  photoCanvas.height = 270;

  loop = new GameLoop(
    (dt) => { game.update(dt); input.endFrame(); },
    () => {
      renderer.render(game);
      if (game.photoRequest) {
        const req = game.photoRequest;
        game.photoRequest = null;
        try {
          photoCanvas.getContext('2d').drawImage(canvas, 0, 0, 480, 270);
          const filterId = store.settings.photoFilter || 'none';
          const filtered = applyFilter(photoCanvas, filterId);
          const url = filtered.toDataURL('image/jpeg', 0.72);
          store.addPhoto({ name: req.name, url, date: new Date().toISOString(), filter: getFilter(filterId).name });
        } catch (e) {
          // storage full or canvas unavailable — the run still scored the photo
        }
      }
    },
  );
  loop.onAutoPause = () => {
    if (game.state === 'riding') game.pause();
  };

  // ---- resize ----
  window.addEventListener('resize', () => renderer.resize());
  window.addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 250));

  // ---- audio unlock on first gesture ----
  const unlockAudio = () => {
    audio.init();
    audio.resume();
    audio.setVolumes({
      master: store.settings.master,
      music: store.settings.music,
      sfx: store.settings.sfx,
      muted: store.settings.muted,
    });
    window.removeEventListener('pointerdown', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
  };
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  // ---- go ----
  loop.start();
  screens.show('menu');
  game.toMenu();

  // expose for debugging in the console
  window.__bajk = { game, renderer, store, audio };
}

boot().catch((err) => {
  console.error('BAJK failed to boot:', err);
  const t = document.getElementById('loading-text');
  if (t) t.textContent = 'Failed to boot: ' + err.message;
});
