// Game: central state machine tying world, player, weather, scoring,
// audio, particles and UI callbacks together. DOM-free except via callbacks.
//
// AAA-feel systems living here:
//  - time scale: hit-stop on crashes, micro slow-mo on big near-misses,
//    critical-condition slow-mo + heartbeat, photo-mode slow-mo
//  - trick chains (Manual → Air → Close Call → Draft…)
//  - slipstream drafting, skid marks, landing bursts
//  - lightning + thunder, per-district music themes and ambience
//  - photo mode at landmarks, achievements

import { Rng } from '../core/rng.js';
import { clamp, hashString, dateKey } from '../core/utils.js';
import { ROAD_WIDTH, UNITS_PER_M } from '../render/road.js';
import { Sky } from '../render/sky.js';
import { Particles } from '../render/particles.js';
import { World } from './world.js';
import { Player } from './player.js';
import { Scoring } from './scoring.js';
import { Weather } from './weather.js';
import { DISTRICTS, districtIndexAt } from './districts.js';
import { getBike, BIKES } from './bikes.js';
import { ACHIEVEMENTS } from './achievements.js';
import { Director } from './director.js';
import { GhostRecorder, GhostPlayer, ghostGapM } from './ghost.js';
import { getFilter, nextFilterId } from '../render/photo-fx.js';
import { Upgrades, applyUpgrades, upgradeEffect } from './upgrades.js';
import { TimeAttack, medalFor, formatTime } from './timeattack.js';
import { GrindState, grindPoints } from './grind.js';

const PLAYER_HALF_W = 90; // world units (~0.45 m)

export const LANDMARK_NAMES = {
  'castle': 'Bratislava Castle',
  'cathedral': "St. Martin's Cathedral",
  'michaels-gate': "Michael's Gate",
  'blue-church': 'The Blue Church',
  'ufo-bridge': 'Most SNP — UFO Bridge',
  'slavin': 'Slavín Memorial',
  'kamzik': 'Kamzík TV Tower',
  'devin': 'Devín Castle',
  'danubiana': 'Danubiana Museum',
  'eurovea': 'Eurovea',
  'town-hall': 'Old Town Hall',
  'cumil': 'Čumil',
  'fountain': 'Roland Fountain',
  'panelak-a': 'Panelák', 'panelak-b': 'Panelák', 'panelak-c': 'Panelák',
};

// achievements that can unlock mid-run (checked on events)
const LIVE_ACHIEVEMENTS = new Set(['combo-x8', 'chain-5', 'photographer', 'first-km', 'speed-demon']);

export class Game {
  /**
   * @param {object} deps { store, audio, input, sprites, renderer, callbacks }
   * callbacks: { onHud, onToast, onDistrict, onStateChange, onResults, onAchievement }
   */
  constructor(deps) {
    this.store = deps.store;
    this.audio = deps.audio;
    this.input = deps.input;
    this.sprites = deps.sprites;
    this.renderer = deps.renderer;
    this.cb = deps.callbacks || {};

    this.settings = this.store.settings;
    this.sky = new Sky();
    this.particles = new Particles(500);
    this.scoring = new Scoring();

    this.state = 'menu'; // 'menu' | 'riding' | 'paused' | 'dying' | 'results'
    this.time = 0;
    this.frameId = 0;
    this.shake = 0;
    this.showPlayerInMenu = true;
    this.daily = false;
    this.mode = 'endless'; // 'endless' | 'timeattack'
    this.runDate = '';

    this.world = new World(Date.now());
    this.director = new Director(new Rng(Date.now()));
    this.world.director = this.director;
    this.weather = new Weather(new Rng(Date.now()));
    this.player = new Player(getBike(this.store.data.selectedBike));

    this.currentDistrict = -1;
    this.visitedDistricts = new Set();
    this.summitHit = false;
    this.lapSeen = 0;
    this.deathT = 0;
    this.hudTick = 0;
    this.lastResult = null;
    this._resetRunState();

    this._bindAudioSettings();
    this._enterMenu();
  }

  _resetRunState() {
    // time-scale / game feel
    this.hitStopT = 0;
    this.slowMoT = 0;
    this.slowMoScale = 1;
    this.lightningFlash = 0;
    this.lightningSeed = 1;
    this.rainbowT = 0;
    this.photoFlash = 0;
    this.heartbeatT = 0;
    // photo mode
    this.photoMode = null;
    this.photoTarget = null;
    this.photoRequest = null;
    this.photoCooldownT = 0;
    this.photographed = new Set();
    // tricks & misc
    this.prevWheelie = false;
    this.skidT = 0;
    this.skidSoundT = 0;
    this.runStats = { summit: false, reachedDevin: false, tramNearMisses: 0, nightScore: 0, photos: 0 };
    this.newAchievements = [];
    // ghost racer
    this.ghostRecorder = null;
    this.ghostPlayer = null;
    this.ghostState = null;
    this.ghostBikeId = null;
    this.ghostFinalZ = 0;
    this.ghostBeaten = false;
    // time attack
    this.ta = null;
    this.taResult = null;
    this.taStartM = 0;
    this.taFinal = null;
    this.lastCheckpoint = 0;
    // rail grind
    this.grind = new GrindState();
    this.grindSoundT = 0;
  }

  _bindAudioSettings() {
    const s = this.settings;
    this.audio.setVolumes({ master: s.master, music: s.music, sfx: s.sfx, muted: s.muted });
  }

  applySettings() {
    this.settings = this.store.settings;
    this._bindAudioSettings();
    if (this.renderer) this.renderer.setQuality(this.settings.quality === 'low' ? 'low' : 'high');
  }

  // ---------------------------------------------------------------- states

  _enterMenu() {
    this.state = 'menu';
    this.daily = false;
    this.world.reset();
    this.player.reset();
    this.player.bike = getBike(this.store.data.selectedBike);
    this.weather.reset(new Rng(Date.now()));
    this.weather.dayTime = 17.2; // golden hour menu
    this.scoring.reset();
    this.particles.clear();
    this.currentDistrict = -1;
    this.visitedDistricts.clear();
    this._resetRunState();
    this.audio.setMusic('menu');
    this.audio.setRain(false);
    this.audio.setAmbient(null);
    if (this.cb.onStateChange) this.cb.onStateChange('menu');
  }

  toMenu() {
    this._enterMenu();
  }

  /** Start a new run. daily=true uses the date-seeded world. */
  startRun(daily = false, mode = 'endless') {
    this.daily = daily;
    this.mode = mode;
    this.runDate = dateKey();
    const seed = daily ? hashString('bajk-daily-' + this.runDate) : (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
    this.world = new World(seed);
    this.director = new Director(new Rng((seed ^ 0x51ed270b) >>> 0));
    this.world.director = this.director;
    this.weather = new Weather(new Rng((seed ^ 0x9e3779b9) >>> 0));
    // bike upgrades: apply purchased tiers to stats and the sprint pool
    const bikeId = this.store.data.selectedBike;
    const tiers = new Upgrades(this.store.data.upgrades).getTiers(bikeId);
    this.player = new Player(applyUpgrades(getBike(bikeId), tiers));
    this.player.staminaMax = 100 * upgradeEffect('stamina', tiers.stamina);
    this.player.stamina = this.player.staminaMax;
    this.scoring.reset();
    this.particles.clear();
    this.currentDistrict = -1;
    this.visitedDistricts.clear();
    this.summitHit = false;
    this.lapSeen = 0;
    this.deathT = 0;
    this.shake = 0;
    this._resetRunState();
    // time attack: fixed 3 km sprint against the clock
    this.taStartM = this.player.distanceM;
    if (mode === 'timeattack') {
      this.ta = new TimeAttack(this.store.data.timeAttack || null);
    }
    // ghost racer (endless only): record this run; replay the stored best ghost
    this.ghostRecorder = mode === 'endless' ? new GhostRecorder() : null;
    if (mode === 'endless') {
      try {
        const g = this.store.ghost;
        if (g && Array.isArray(g.samples) && g.samples.length >= 6) {
          this.ghostPlayer = new GhostPlayer(g);
          this.ghostBikeId = g.bikeId || null;
          this.ghostFinalZ = g.samples[g.samples.length - 3];
        }
      } catch { this.ghostPlayer = null; }
    }
    this.state = 'riding';
    this.audio.init();
    this.audio.resume();
    this.audio.setMusic('ride');
    this.audio.setIntensity(0.2);
    this.audio.setDistrictTheme(DISTRICTS[0].id);
    this.audio.setAmbient(this._ambientForDistrict(DISTRICTS[0]));
    if (this.cb.onStateChange) this.cb.onStateChange('riding');
    if (this.cb.onDistrict) this.cb.onDistrict(DISTRICTS[0], true);
  }

  pause() {
    if (this.state !== 'riding') return;
    this.state = 'paused';
    this.audio.suspend();
    if (this.cb.onStateChange) this.cb.onStateChange('paused');
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'riding';
    this.audio.unsuspend();
    if (this.cb.onStateChange) this.cb.onStateChange('riding');
  }

  /** Time Attack finish: medal, best time persistence, then end the run. */
  _finishTimeAttack(res) {
    const medal = medalFor(res.timeSec);
    const prev = this.store.data.timeAttack;
    const isBest = !prev || res.timeSec < prev.timeSec;
    if (isBest) {
      this.store.data.timeAttack = { timeSec: res.timeSec, splits: this.ta.splits, medal };
      this.store.save();
    }
    this.taFinal = { timeSec: res.timeSec, medal, isBest, splits: this.ta.splits };
    this.scoring.trick('Finish!', 500, this.weather.scoreMult, 'Finish');
    this.audio.unlock();
    this.endRun('finish');
  }

  /** End the run early (quit from pause) or after death animation. */
  endRun(reason = 'quit') {
    if (this.state === 'results') return;
    this.state = 'results';
    this.audio.setMusic('menu');
    this.audio.setRain(false);
    this.audio.setAmbient(null);
    this.audio.updateRideBed(0, 'asphalt', false, false);

    const p = this.player;
    const dist = this.world.districtAt(p.playerZ);
    const run = {
      score: Math.round(this.scoring.score),
      distance: p.distanceM,
      topSpeed: p.topSpeed,
      district: dist.district.nameEn,
      bestCombo: this.scoring.bestMultiplier,
      bestChain: this.scoring.bestChain,
      nearMisses: this.scoring.nearMisses,
      halusky: this.scoring.halusky,
      magnets: this.scoring.magnets,
      date: this.runDate,
      daily: this.daily,
      reason,
      summit: this.runStats.summit,
      reachedDevin: this.runStats.reachedDevin,
      tramNearMisses: this.runStats.tramNearMisses,
      nightScore: Math.round(this.runStats.nightScore),
      laps: this.world.lap,
      photos: this.runStats.photos,
      conditionLeft: p.condition,
      ghostBeaten: this.ghostBeaten,
      mode: this.mode,
      taTime: this.taFinal ? this.taFinal.timeSec : null,
      taMedal: this.taFinal ? this.taFinal.medal : null,
      taBest: this.taFinal ? this.taFinal.isBest : false,
    };
    const record = this.store.recordRun(run, BIKES);

    // save this run as the new best ghost if it went furthest
    const prevGhost = this.store.ghost;
    if (this.ghostRecorder && (!prevGhost || run.distance > (prevGhost.distanceM || 0))) {
      const data = this.ghostRecorder.data;
      if (data.samples.length >= 6) {
        this.store.saveGhost({
          ...data,
          distanceM: Math.round(run.distance),
          score: Math.round(run.score),
          date: run.date,
          bikeId: this.player.bike.id,
        });
      }
    }

    // full achievement evaluation at end of run
    const newAch = [];
    for (const a of ACHIEVEMENTS) {
      if (this.store.hasAchievement(a.id)) continue;
      let ok = false;
      try { ok = a.check(run, this.store.data.stats, this.store); } catch { ok = false; }
      if (ok && this.store.unlockAchievement(a.id)) {
        newAch.push(a.id);
        this.newAchievements.push(a.id);
      }
    }
    record.achievements = newAch;

    this.lastResult = { run, record };
    if (record.isBest || record.unlocks.length > 0 || newAch.length > 0) this.audio.unlock();
    else this.audio.gameOver();
    if (this.cb.onResults) this.cb.onResults(this.lastResult);
    if (this.cb.onStateChange) this.cb.onStateChange('results');
  }

  // ---------------------------------------------------------------- update

  /**
   * Simulation dt after time-scale effects: hit-stop freezes, slow-mo scales,
   * photo mode and critical condition slow things down.
   */
  _computeSimDt(dt) {
    if (this.hitStopT > 0) { this.hitStopT -= dt; return 0; }
    let scale = 1;
    if (this.slowMoT > 0) { this.slowMoT -= dt; scale = this.slowMoScale; }
    if (this.photoMode) scale *= 0.25;
    if (this.state === 'riding' && this.player.condition > 0 && this.player.condition < 25) scale *= 0.82;
    return dt * scale;
  }

  update(dt) {
    this.time += dt;
    this.frameId++;
    this.shake = Math.max(0, this.shake - dt * 30);
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 2.2);
    this.photoFlash = Math.max(0, this.photoFlash - dt * 3);
    this.rainbowT = Math.max(0, this.rainbowT - dt);

    // global hotkeys
    if (this.input.wasPressed('mute')) {
      this.store.setSetting('muted', !this.settings.muted);
      this.applySettings();
    }

    const simDt = this._computeSimDt(dt);

    switch (this.state) {
      case 'menu': this._updateMenu(simDt); break;
      case 'riding': this._updateRiding(simDt, dt); break;
      case 'dying': this._updateDying(simDt); break;
      case 'paused':
        if (this.input.wasPressed('pause')) this.resume();
        break;
      case 'results': break;
    }

    this.particles.update(simDt);
    this.scoring.update(simDt);
  }

  _updateMenu(dt) {
    // attract-mode drift through the city
    const p = this.player;
    p.cameraZ += 520 * dt;
    p.speed = 520;
    p.playerX = Math.sin(this.time * 0.22) * 0.32;
    p.lean = Math.cos(this.time * 0.22) * 0.3;
    p.pedalPhase += dt * 7;
    p.wheelie = 0;
    p.hopY = 0;
    p.crashT = 0;
    p.boostingT = 0;
    this.weather.dayTime = 17.2;
    this.weather.update(dt * 0.2);
    this.world.update(dt, p.cameraZ, 0.15, {});
    this.world.setLap(Math.floor(p.cameraZ / this.world.trackLength));
    this.audio.updateRideBed(0.25, 'asphalt', true, false, p.pedalPhase);
    // keep the demo centered on a scenic district
    const di = districtIndexAt(p.cameraZ / UNITS_PER_M);
    if (di !== this.currentDistrict) {
      this.currentDistrict = di;
      if (this.cb.onDistrict) this.cb.onDistrict(DISTRICTS[di], false);
    }
  }

  _updateRiding(simDt, realDt) {
    const dt = simDt;
    const input = this.input;
    const p = this.player;
    const world = this.world;
    const weather = this.weather;
    const score0 = this.scoring.score;

    if (input.wasPressed('pause')) { this.pause(); return; }
    if (input.wasPressed('photo')) this._startPhoto();
    if (input.wasPressed('filter')) {
      const next = nextFilterId(this.store.settings.photoFilter || 'none');
      this.store.setSetting('photoFilter', next);
      this._toast('Photo filter: ' + getFilter(next).name + ' (F to cycle)');
    }

    // ---- photo mode timer (real time) ----
    if (this.photoMode) {
      const pm = this.photoMode;
      pm.t -= realDt;
      if (!pm.captured && pm.t <= 0.8) {
        pm.captured = true;
        this.audio.photoShutter();
        this.photoFlash = 1;
        this.photoRequest = { name: pm.name };
        this.photographed.add(pm.key);
        this.runStats.photos++;
        this.scoring.trick('📸 ' + pm.name, 150, weather.scoreMult, 'Photo');
        this._checkAchievementsLive();
      }
      if (pm.t <= 0) { this.photoMode = null; this.photoCooldownT = 2.5; }
    }
    if (this.photoCooldownT > 0) this.photoCooldownT -= realDt;

    // ---- critical condition: heartbeat ----
    if (p.condition < 25 && p.condition > 0) {
      this.heartbeatT -= realDt;
      if (this.heartbeatT <= 0) {
        this.audio.heartbeat();
        this.heartbeatT = 0.45 + (p.condition / 25) * 0.55;
      }
    }

    // ---- player input ----
    // hop input buffering: a press up to 0.12 s before landing still hops
    const playerInput = {
      steer: input.steerAxis,
      sprint: input.isHeld('sprint'),
      brake: input.isHeld('brake'),
      hopPressed: input.wasPressed('hop') || (typeof input.wasPressedWithin === 'function' && input.wasPressedWithin('hop', 0.12)),
      wheelieHeld: input.isHeld('wheelie'),
    };

    if (input.wasPressed('bell')) {
      this.audio.bell();
      const n = world.ringBell(p.playerZ);
      if (n > 0) {
        this.scoring.trick('Ding ding!', 15 * n, weather.scoreMult, 'Ding!');
        this.audio.chain(this.scoring.chain);
        this._toast(n > 2 ? `Pozor! ${n} pedestrians jumped aside` : 'Ding ding!');
      }
    }

    const events = {
      onHop: () => this.audio.hop(),
      onLand: () => {
        this.audio.land();
        this.shake = Math.max(this.shake, 2);
        const w = this.renderer.canvas.width, h = this.renderer.canvas.height;
        this.particles.emitLandingBurst(w / 2 + p.playerX * w * 0.05, h * 0.94, world.segmentAt(p.playerZ).surface);
      },
      onBoost: () => {
        this.audio.boost();
        this._toast('Boost!');
        this.shake = Math.max(this.shake, 4);
      },
      onExhausted: () => {
        this.audio.exhausted();
        this._toast('Vyčerpaný! Ease off and recover');
      },
      onWheelie: (wdt) => {
        this.scoring.score += 12 * wdt * this.scoring.multiplier * weather.scoreMult;
      },
      onOffroad: () => { this.shake = Math.max(this.shake, 3); },
    };

    p.update(dt, playerInput, world, weather, events);

    // ---- ghost racer: record your line, replay your best ----
    if (this.ghostRecorder) this.ghostRecorder.update(dt, p.distanceM, p.playerX, p.speed01);
    if (this.ghostPlayer) {
      this.ghostState = this.ghostPlayer.update(dt);
      if (!this.ghostBeaten && p.distanceM > this.ghostFinalZ) {
        this.ghostBeaten = true;
        this.scoring.trick('Ghost beaten!', 200, weather.scoreMult, 'Ghost');
        this._toast('You beat your ghost!');
        this.audio.unlock();
      }
    }

    // ---- time attack: clock, checkpoints, finish ----
    if (this.ta) {
      const res = this.ta.update(dt, p.distanceM - this.taStartM);
      this.taResult = res;
      if (res.checkpoint > this.lastCheckpoint) {
        this.lastCheckpoint = res.checkpoint;
        if (!res.finished) {
          const diff = res.splitDiff !== null && res.splitDiff !== undefined
            ? ` (${res.splitDiff >= 0 ? '+' : ''}${res.splitDiff.toFixed(1)}s)` : '';
          this._toast(`Checkpoint ${res.checkpoint}/6${diff}`);
          this.audio.uiConfirm();
        }
      }
      if (res.finished) { this._finishTimeAttack(res); return; }
    }

    // ---- rail grind: wheelie over tram rails ----
    {
      const seg = world.segmentAt(p.playerZ);
      const onRails = seg.props.some((pr) => pr.decal && pr.type === 'rails');
      const g = this.grind.update(dt, {
        onRails,
        wheelieHeld: input.isHeld('wheelie'),
        speed01: p.speed01,
        grounded: p.grounded,
      });
      if (g.justStarted) {
        this.scoring.trick('Grind!', 25, weather.scoreMult, 'Grind');
        this.audio.chain(this.scoring.chain);
      }
      if (g.elapsedDelta > 0) {
        this.scoring.score += grindPoints(g.elapsedDelta, this.scoring.multiplier * weather.scoreMult);
        const w = this.renderer.canvas.width, h = this.renderer.canvas.height;
        if (Math.random() < dt * 40) {
          this.particles.emitSparks(w / 2 + p.playerX * w * 0.05, h * 0.9, 2);
        }
        this.grindSoundT -= dt;
        if (this.grindSoundT <= 0) { this.audio.skid(); this.grindSoundT = 0.18; }
      }
    }

    // ---- wheelie edge → Manual trick in the chain ----
    const wheelieNow = p.wheelie > 0.5;
    if (wheelieNow && !this.prevWheelie) {
      this.scoring.trick('Manual!', 30, weather.scoreMult, 'Manual');
      this.audio.chain(this.scoring.chain);
      this._checkAchievementsLive();
    }
    this.prevWheelie = wheelieNow;

    // ---- slipstream drafting ----
    for (const o of world.dynamics) {
      if (o.hazard !== 'vehicle') continue;
      const dz = o.z - p.playerZ;
      if (dz > 150 && dz < 900) {
        const dx = Math.abs(o.offset - p.playerX * ROAD_WIDTH);
        if (dx < 320) {
          p.addBoost(7 * dt);
          if (!o.drafted) {
            o.drafted = true;
            this.scoring.trick('Draft!', 20, weather.scoreMult, 'Draft');
            this.audio.chain(this.scoring.chain);
          }
        }
      }
    }

    // ---- world & weather ----
    // difficulty: proven linear curve blended with the director's smooth
    // distance curve; post-crash grace zone thins traffic for 150 m
    const baseDiff = p.distanceM / 6000 + world.lap * 0.35;
    const grace = this.director.inGraceZone(p.distanceM) ? 0.3 : 1;
    const difficulty = clamp((baseDiff * 0.7 + this.director.difficultyAt(p.distanceM) * 0.3) * grace, 0, 1.5);
    world.update(dt, p.cameraZ, difficulty, {
      onTramBell: () => this.audio.tramBell(),
      playerSpeed: p.speed,
    });
    weather.update(dt);
    const prevWeatherType = weather.type;
    const wChange = weather.consumeChange();
    if (wChange) {
      // rainbow when rain clears into sun
      if (wChange === 'clear' && prevWeatherType === 'rain') this.rainbowT = 6;
      this.audio.setRain(wChange === 'rain', weather.intensity);
      const labels = { clear: 'Clear skies', wind: 'Windy on the Danube!', rain: 'Rain! Slippery cobbles', fog: 'Danube fog — 1.5x score' };
      this._toast(labels[wChange] || wChange);
    }
    this.audio.setRain(weather.rainAmount > 0.1, weather.rainAmount);
    if (weather.consumeLightning()) {
      this.audio.thunder();
      this.lightningFlash = 1;
      this.lightningSeed = (Math.random() * 1e9) | 0;
      this.shake = Math.max(this.shake, 3);
    }

    // ---- district transitions ----
    const di = districtIndexAt(p.playerZ / UNITS_PER_M);
    if (di !== this.currentDistrict) {
      this.currentDistrict = di;
      const d = DISTRICTS[di];
      if (this.cb.onDistrict) this.cb.onDistrict(d, true);
      this.audio.districtFanfare();
      this.audio.setDistrictTheme(d.id);
      this.audio.setAmbient(this._ambientForDistrict(d));
      if (d.id === 'devin') this.runStats.reachedDevin = true;
      if (!this.visitedDistricts.has(di + world.lap * 100)) {
        this.visitedDistricts.add(di + world.lap * 100);
        this.scoring.districtBonus(d.nameSk, 250);
      }
      if (d.id === 'castle-hill') this.summitHit = false;
    }

    // ---- castle summit bonus ----
    const distNow = world.districtAt(p.playerZ);
    if (distNow.district.id === 'castle-hill' && !this.summitHit && distNow.localM >= (distNow.district.summitAtM || 440)) {
      this.summitHit = true;
      this.runStats.summit = true;
      this.scoring.districtBonus('Vrchol! Castle summit', 1000);
      this._toast('Vrchol! Castle summit +1000');
      this.particles.emitConfetti(this.renderer.canvas.width, this.renderer.canvas.height);
      this.audio.unlock();
      this.shake = Math.max(this.shake, 5);
      this._checkAchievementsLive();
    }

    // ---- lap bonus ----
    if (world.lap > this.lapSeen) {
      this.lapSeen = world.lap;
      this.scoring.districtBonus(`Lap ${world.lap + 1}`, 500);
      this._toast(`Lap ${world.lap + 1}! Score x${(1 + world.lap * 0.5).toFixed(1)}`);
      this.particles.emitConfetti(this.renderer.canvas.width, this.renderer.canvas.height);
      this._checkAchievementsLive();
    }

    // ---- collisions & pickups ----
    this._collisions(dt);

    // ---- scoring ----
    const lapMult = 1 + world.lap * 0.5;
    this.scoring.addDistance(p.speed, dt, weather.scoreMult * lapMult);
    if (weather.isNight) this.runStats.nightScore += this.scoring.score - score0;

    // ---- particles ----
    this._emitParticles(dt);

    // ---- audio beds ----
    const seg = world.segmentAt(p.playerZ);
    this.audio.updateRideBed(clamp(p.speed01, 0, 1), seg.surface, true, p.boostingT > 0, p.pedalPhase);
    this.audio.setIntensity(clamp(p.speed01 * 0.7 + this.scoring.multiplier * 0.05, 0, 1));

    // ---- cobble rumble shake ----
    if (seg.surface === 'cobble' && p.speed01 > 0.25 && p.grounded) {
      this.shake = Math.max(this.shake, p.speed01 * 2.4);
    }

    // ---- death ----
    if (p.isDead) {
      this.state = 'dying';
      this.deathT = 1.4;
      this.hitStopT = Math.max(this.hitStopT, 0.1);
      this.slowMoT = Math.max(this.slowMoT, 1.0);
      this.slowMoScale = 0.3;
      this.audio.crash();
      this.audio.gameOver();
      this.shake = 16;
      p.crashT = 0.55;
      p.crashDir = Math.random() < 0.5 ? -1 : 1;
    }

    // ---- HUD (throttled) + photo target scan ----
    this.hudTick += realDt;
    if (this.hudTick > 0.05 && this.cb.onHud) {
      this.hudTick = 0;
      this._updatePhotoTarget();
      this.cb.onHud(this.hudState());
    }
  }

  _updateDying(dt) {
    const p = this.player;
    this.deathT -= dt;
    p.speed = Math.max(0, p.speed - 2200 * dt);
    p.cameraZ += p.speed * dt;
    p.crashT = Math.max(p.crashT, 0.3);
    this.world.update(dt, p.cameraZ, 0, {});
    this.audio.updateRideBed(clamp(p.speed01, 0, 1), 'asphalt', p.speed > 100, false);
    if (this.deathT <= 0) this.endRun('crash');
  }

  // ---------------------------------------------------------------- collisions

  _collisions(dt) {
    const p = this.player;
    const world = this.world;
    const playerZ = p.playerZ;
    const playerXWorld = p.playerX * ROAD_WIDTH;
    const weather = this.weather;

    // ---- dynamic objects ----
    for (const o of world.dynamics) {
      const dz = o.z - playerZ;
      if (dz > 400 || dz < -400) { o.prevDz = dz; continue; }
      const dx = Math.abs(o.offset - playerXWorld);
      const hitDist = (o.w / 2 + PLAYER_HALF_W) * 0.82;

      if (Math.abs(dz) < 160 && dx < hitDist) {
        // contact!
        if (o.low && p.hopY > 50) {
          if (!o.cleared) {
            o.cleared = true;
            this.scoring.trick('Air!', 40, weather.scoreMult, 'Air');
            this.audio.hop();
            this.audio.chain(this.scoring.chain);
          }
        } else if (p.invulnT <= 0) {
          this._hitObstacle(o, dx);
        }
      } else if (!o.nearMissed && o.prevDz > 0 && dz <= 0 && p.speed01 > 0.4) {
        // just passed — near miss?
        const nearDist = (o.w / 2 + PLAYER_HALF_W) * 2.1;
        if (dx < nearDist && dx >= hitDist && !o.low) {
          o.nearMissed = true;
          this.scoring.nearMiss(weather.scoreMult);
          this.audio.nearMiss(this.scoring.multiplier);
          this.audio.chain(this.scoring.chain);
          if (o.type === 'tram') this.runStats.tramNearMisses++;
          // micro slow-mo on big-combo near misses — pure game feel
          if (this.scoring.multiplier >= 3) {
            this.slowMoT = Math.max(this.slowMoT, 0.12);
            this.slowMoScale = 0.55;
          }
          this.shake = Math.max(this.shake, 1.5);
          this._checkAchievementsLive();
        }
      }
      o.prevDz = dz;
    }

    // ---- static props ----
    world.forEachStaticNear(playerZ, 12, (prop, dz) => {
      if (prop.type === 'pickup') {
        this._tryPickup(prop, dz, playerXWorld);
        return;
      }
      const dx = Math.abs(prop.offset - playerXWorld);
      const hitDist = prop.fullWidth ? Infinity : (prop.w / 2 + PLAYER_HALF_W) * 0.82;
      if (Math.abs(dz) > 150 || dx > hitDist) return;

      if (prop.low && p.hopY > 45) {
        if (!prop.clearedLap || prop.clearedLap !== world.lap) {
          prop.clearedLap = world.lap;
          const label = prop.type === 'rails' ? 'Rail Hop!' : 'Air!';
          this.scoring.trick(label, 40, weather.scoreMult, prop.type === 'rails' ? 'Rail Hop' : 'Air');
          this.audio.chain(this.scoring.chain);
          if (prop.type === 'rails') {
            const w = this.renderer.canvas.width, h = this.renderer.canvas.height;
            this.particles.emitSparks(w / 2, h * 0.85, 10);
          }
        }
        return;
      }
      if (p.invulnT > 0) return;

      if (prop.type === 'rails') {
        if (p.speed01 > 0.3) {
          this._hitStatic(prop, true);
        }
      } else if (prop.type === 'manhole' && weather.rainAmount > 0.3) {
        this._hitStatic(prop, false, true); // slippery manhole in rain
      } else if (prop.type === 'pothole' || prop.type === 'manhole' || prop.type === 'cone') {
        this._hitStatic(prop, false);
      } else {
        this._hitStatic(prop, prop.hazard === 'vehicle');
      }
    });
  }

  _hitObstacle(o, dx) {
    const p = this.player;
    const isVehicle = o.hazard === 'vehicle';
    const dir = Math.sign(o.offset - p.playerX * ROAD_WIDTH) || 1;
    const applied = p.damage(o.damage, { crash: isVehicle && o.mass >= 2, dir: -dir });
    if (!applied) return;
    this.director.registerCrash(p.distanceM);
    this.scoring.combo = 0;
    this.scoring.multiplier = 1;
    this.scoring.comboT = 0;
    this.scoring.breakChain();
    if (isVehicle) {
      // hit-stop + slow-mo + sparks: the crash should FEEL like a crash
      this.hitStopT = Math.max(this.hitStopT, 0.09);
      this.slowMoT = Math.max(this.slowMoT, 0.3);
      this.slowMoScale = 0.35;
      this.audio.crash();
      if (o.type === 'car' || o.type === 'tram') this.audio.horn();
      this.shake = Math.max(this.shake, 10 + o.mass * 2);
      this._toast(o.type === 'tram' ? 'Pozor, električka!' : 'Crash!');
      const w = this.renderer.canvas.width, h = this.renderer.canvas.height;
      this.particles.emitSparkle(w / 2, h * 0.8, '#ffd166');
      this.particles.emitSparks(w / 2, h * 0.8, 14);
    } else {
      this.audio.scrape();
      this.shake = Math.max(this.shake, 5);
      this._toast(o.hazard === 'person' ? 'Sorry! Prepáčte!' : 'Ouch!');
    }
    // knock the player sideways away from the obstacle
    p.playerX -= dir * 0.12;
  }

  _hitStatic(prop, big, slippery = false) {
    const p = this.player;
    const applied = p.damage(prop.damage, { crash: big, slowFactor: slippery ? 0.7 : 0.85 });
    if (!applied) return;
    this.director.registerCrash(p.distanceM);
    this.scoring.combo = 0;
    this.scoring.multiplier = 1;
    this.scoring.comboT = 0;
    this.scoring.breakChain();
    if (big) {
      this.hitStopT = Math.max(this.hitStopT, 0.06);
      this.audio.crash();
      this.shake = Math.max(this.shake, 9);
      this._toast(prop.type === 'barrier' ? 'Construction! Stava sa!' : 'Crash!');
      const w = this.renderer.canvas.width, h = this.renderer.canvas.height;
      this.particles.emitSparks(w / 2, h * 0.85, 8);
    } else {
      this.audio.scrape();
      this.shake = Math.max(this.shake, prop.type === 'pothole' ? 5 : 3);
      if (slippery) {
        this._toast('Smyk! Slippery!');
        p.slivovicaT = Math.max(p.slivovicaT, 1.2); // wobble
      } else if (prop.type === 'pothole') {
        this._toast('Pothole!');
      }
    }
  }

  _tryPickup(prop, dz, playerXWorld) {
    const p = this.player;
    const world = this.world;
    if (prop.collectedLap === world.lap) return;
    if (Math.abs(dz) > 170) return;
    const dx = Math.abs(prop.offset - playerXWorld);
    if (dx > 220) return;
    if (p.hopY > 200) return; // too high to grab

    prop.collectedLap = world.lap;
    const mult = this.weather.scoreMult;
    this.scoring.pickup(prop.kind, mult);
    const sx = this.renderer.canvas.width / 2 + (prop.offset - playerXWorld) * 0.2;
    const sy = this.renderer.canvas.height * 0.75;
    if (prop.kind === 'halusky') {
      p.addStamina(35);
      p.heal(4);
      this.audio.pickup();
      this.particles.emitSparkle(sx, sy, '#ffd166');
    } else if (prop.kind === 'magnet') {
      this.store.addMagnets(1);
      this.audio.magnet();
      this.particles.emitSparkle(sx, sy, '#ff8fa3');
    } else if (prop.kind === 'slivovica') {
      p.drinkSlivovica();
      this.audio.slivovica();
      this.particles.emitSparkle(sx, sy, '#ff9d5d');
      this._toast('Slivovica! Hold on…');
      this.shake = Math.max(this.shake, 3);
    }
  }

  // ---------------------------------------------------------------- particles

  _emitParticles(dt) {
    const p = this.player;
    const w = this.renderer.canvas.width;
    const h = this.renderer.canvas.height;
    const seg = this.world.segmentAt(p.playerZ);
    const px = w / 2 + p.playerX * w * 0.05;
    const py = h * 0.94;

    // cobble / offroad dust
    if (p.grounded && p.speed01 > 0.3 && (seg.surface === 'cobble' || p.offroad)) {
      if (Math.random() < dt * 30) this.particles.emitDust(px, py, seg.surface);
    }
    // skid marks under hard braking
    if (this.input.isHeld('brake') && p.speed01 > 0.45 && p.grounded) {
      this.skidT -= dt;
      if (this.skidT <= 0) {
        this.skidT = 0.03;
        const scroll = p.speed * h / 640; // approx road scroll near the player
        this.particles.emitSkid(px, py, scroll);
      }
      this.skidSoundT -= dt;
      if (this.skidSoundT <= 0) { this.audio.skid(); this.skidSoundT = 0.28; }
    }
    // rain
    if (this.weather.rainAmount > 0.1) {
      this.particles.emitRain(w, h, this.weather.rainAmount, this.weather.windForce, dt);
      if (Math.random() < dt * 20) this.particles.emitSplash(px + (Math.random() - 0.5) * w * 0.4, h * (0.6 + Math.random() * 0.35));
      if (this.weather.rainAmount > 0.25 && Math.random() < dt * 8) {
        this.particles.emitRipple(px + (Math.random() - 0.5) * w * 0.6, h * (0.62 + Math.random() * 0.33));
      }
    }
    // wind leaves in green districts
    if (this.weather.windAmount > 0.3 && (seg.districtRef?.id === 'petrzalka' || seg.districtRef?.id === 'castle-hill' || seg.districtRef?.id === 'devin')) {
      if (Math.random() < dt * 4) this.particles.emitLeaf(w, h, this.weather.windForce);
    }
    // boost speed lines
    if (p.boostingT > 0 && this.settings.speedlines !== false) {
      if (Math.random() < dt * 40) this.particles.emitSpeedline(w, h, w / 2);
    }
  }

  // ---------------------------------------------------------------- photo mode

  _updatePhotoTarget() {
    if (this.photoMode || this.photoCooldownT > 0 || this.state !== 'riding') {
      this.photoTarget = null;
      return;
    }
    const world = this.world;
    const n = world.segments.length;
    const startIdx = world._segIndexAt(this.player.playerZ);
    for (let d = 8; d < 45; d += 2) {
      const idx = (startIdx + d) % n;
      const seg = world.segments[idx];
      for (const sp of seg.sprites) {
        if (!sp.landmark || !LANDMARK_NAMES[sp.name]) continue;
        const key = idx + ':' + sp.name;
        if (this.photographed.has(key)) continue;
        this.photoTarget = { key, name: LANDMARK_NAMES[sp.name] };
        return;
      }
    }
    this.photoTarget = null;
  }

  _startPhoto() {
    if (!this.photoTarget || this.photoMode || this.state !== 'riding') return;
    this.photoMode = { t: 1.6, name: this.photoTarget.name, key: this.photoTarget.key, captured: false };
    this.photoTarget = null;
  }

  // ---------------------------------------------------------------- achievements

  _liveRunStats() {
    const p = this.player;
    return {
      distance: p.distanceM,
      topSpeed: p.topSpeed,
      bestCombo: this.scoring.bestMultiplier,
      bestChain: this.scoring.bestChain,
      summit: this.runStats.summit,
      reachedDevin: this.runStats.reachedDevin,
      tramNearMisses: this.runStats.tramNearMisses,
      nightScore: this.runStats.nightScore,
      laps: this.world.lap,
      photos: this.store.data.stats.photos || 0,
      reason: null,
      conditionLeft: p.condition,
    };
  }

  _checkAchievementsLive() {
    const run = this._liveRunStats();
    for (const a of ACHIEVEMENTS) {
      if (!LIVE_ACHIEVEMENTS.has(a.id)) continue;
      if (this.store.hasAchievement(a.id)) continue;
      let ok = false;
      try { ok = a.check(run, this.store.data.stats, this.store); } catch { ok = false; }
      if (ok) this._unlockAchievement(a);
    }
  }

  _unlockAchievement(a) {
    if (!this.store.unlockAchievement(a.id)) return;
    this.newAchievements.push(a.id);
    this.audio.achievement();
    if (this.cb.onAchievement) this.cb.onAchievement(a);
  }

  // ---------------------------------------------------------------- helpers

  _ambientForDistrict(d) {
    if (d.id === 'old-town') return 'crowd';
    if (d.id === 'embankment' || d.id === 'devin') return 'river';
    if (d.id === 'petrzalka' || d.id === 'castle-hill') return this.weather.isNight ? null : 'birds';
    return null;
  }

  _toast(text) {
    if (this.cb.onToast) this.cb.onToast(text);
  }

  hudState() {
    const p = this.player;
    const dist = this.world.districtAt(p.playerZ);
    return {
      speed: Math.round(p.kmh),
      distance: p.distanceM,
      score: Math.round(this.scoring.score),
      combo: this.scoring.multiplier,
      comboFill: this.scoring.comboFill,
      chain: this.scoring.chain,
      chainFill: this.scoring.chainFill,
      chainNames: this.scoring.chainNames,
      chainMultiplier: this.scoring.chainMultiplier,
      condition: p.condition,
      stamina: (p.stamina / (p.staminaMax || 100)) * 100,
      exhausted: p.exhausted,
      sprinting: p.sprinting,
      boost: p.boost,
      boosting: p.boostingT > 0,
      weather: this.weather.label,
      timeOfDay: this.weather.timeLabel,
      isNight: this.weather.isNight,
      magnets: this.store.magnets,
      district: dist.district,
      districtLocalM: dist.localM,
      lap: this.world.lap,
      popups: this.scoring.popups,
      slivovica: p.slivovicaT > 0,
      photoTarget: this.photoTarget ? this.photoTarget.name : null,
      photoMode: !!this.photoMode,
      photoFilter: getFilter(this.store.settings.photoFilter || 'none').name,
      ghostGap: this.ghostPlayer && this.ghostState ? ghostGapM(p.distanceM, this.ghostState.z) : null,
      mode: this.mode,
      taTime: this.ta && this.taResult ? formatTime(this.taResult.timeSec) : null,
      taCheckpoint: this.taResult ? this.taResult.checkpoint : 0,
      taSplitDiff: this.taResult ? this.taResult.splitDiff : null,
      critical: this.state === 'riding' && p.condition > 0 && p.condition < 25,
      slowMo: this.slowMoT > 0 || this.hitStopT > 0,
    };
  }
}
