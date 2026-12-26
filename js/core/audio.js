// Procedural audio engine — every sound is synthesized with WebAudio.
// No audio files. DOM/AudioContext access only inside init() (user gesture).

import { clamp } from './utils.js';

/**
 * Classic Hermite smoothstep between edge0 and edge1, clamped to 0..1.
 * 3-argument GLSL-style form (utils.smoothstep is the single-arg variant).
 */
export function smoothstep(edge0, edge1, x) {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Adaptive music layer gains for a ride intensity (clamped to 0..1).
 * Vertical stem mixing: layers share tempo and key, only gains crossfade.
 * Kick fades in first, then hats, then the arp at high intensity.
 */
export function layerGains(intensity) {
  const i = clamp(intensity, 0, 1);
  return {
    kick: smoothstep(0.35, 0.55, i),
    hat: smoothstep(0.60, 0.75, i),
    arp: smoothstep(0.80, 0.95, i),
  };
}

// Base voice volumes for the adaptive layers. A voice's volume is
// LAYER_VOL[kind] * layerGain * 0.5, keeping the stems subtle in the mix.
const LAYER_VOL = { kick: 0.5, hat: 0.25, arp: 0.25 };

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.volumes = { master: 0.8, music: 0.55, sfx: 0.85 };
    this.muted = false;

    // Continuous nodes
    this._wind = null;       // { src, filter, gain }
    this._rain = null;       // { src, gain }
    this._engine = null;     // pedal/rolling hum { osc, gain }

    // Music sequencer state
    this._musicTimer = null;
    this._musicStep = 0;
    this._musicMode = 'none'; // 'none' | 'menu' | 'ride'
    this._intensity = 0;      // 0..1 ride intensity
    this.intensity = 0;       // public mirror of _intensity, set via setIntensity()
    this._nextNoteTime = 0;
    this._tempo = 100;
    this._theme = null;       // per-district music theme
    this._ambient = null;     // 'birds' | 'crowd' | 'river' | null
    this._layerGains = null;  // { kick, hat, arp } persistent stem GainNodes (built on init)
  }

  /** Must be called from a user gesture (click/keydown). */
  init() {
    if (this.ready) return;
    if (typeof window === 'undefined') return; // headless (node): no WebAudio
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;

    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : this.volumes.master;
    this.master.connect(c.destination);

    this.musicBus = c.createGain();
    this.musicBus.gain.value = this.volumes.music;
    this.musicBus.connect(this.master);

    this.sfxBus = c.createGain();
    this.sfxBus.gain.value = this.volumes.sfx;
    this.sfxBus.connect(this.master);

    this._buildLayerGains();

    this._buildWind();
    this._buildRain();
    this._buildRoll();
    this.ready = true;

    // If music was requested before the context existed (autoplay policy),
    // start the sequencer now.
    if (this._musicMode !== 'none') {
      const m = this._musicMode;
      this._musicMode = 'none';
      this.setMusic(m);
    }
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  setVolumes({ master, music, sfx, muted }) {
    if (master !== undefined) this.volumes.master = master / 100;
    if (music !== undefined) this.volumes.music = music / 100;
    if (sfx !== undefined) this.volumes.sfx = sfx / 100;
    if (muted !== undefined) this.muted = muted;
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.volumes.music, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
  }

  // ---------------------------------------------------------- continuous beds

  _noiseBuffer(seconds = 2) {
    const c = this.ctx;
    const buf = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _buildWind() {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this._noiseBuffer(3);
    src.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 400;
    filter.Q.value = 0.6;
    const gain = c.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.sfxBus);
    src.start();
    this._wind = { src, filter, gain };
  }

  _buildRain() {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this._noiseBuffer(3);
    src.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1400;
    const gain = c.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.sfxBus);
    src.start();
    this._rain = { src, gain };
  }

  _buildRoll() {
    // Tyre roll / pedal hum: low triangle osc + noise, pitch rises with speed
    const c = this.ctx;
    const osc = c.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 60;
    const gain = c.createGain();
    gain.gain.value = 0;
    osc.connect(gain).connect(this.sfxBus);
    osc.start();
    this._engine = { osc, gain };
  }

  /** Persistent stem gains for the adaptive music layers, fed into the music bus. */
  _buildLayerGains() {
    const c = this.ctx;
    const lg = layerGains(this.intensity);
    const stem = (v) => {
      const g = c.createGain();
      g.gain.value = v;
      g.connect(this.musicBus);
      return g;
    };
    this._layerGains = { kick: stem(lg.kick), hat: stem(lg.hat), arp: stem(lg.arp) };
  }

  /** speed01: 0..1, surface: 'asphalt'|'cobble', active: riding or not */
  updateRideBed(speed01, surface, active, boosting, pedalPhase = 0) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const windGain = active ? 0.025 + speed01 * speed01 * 0.16 : 0;
    this._wind.gain.gain.setTargetAtTime(windGain, t, 0.15);
    this._wind.filter.frequency.setTargetAtTime(300 + speed01 * 900, t, 0.2);
    let rollGain = active ? 0.012 + speed01 * 0.05 : 0;
    // pedaling rhythm: the drivetrain hum pulses with each power stroke
    if (active && pedalPhase) {
      rollGain *= 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(pedalPhase * 2));
    }
    this._engine.gain.gain.setTargetAtTime(rollGain, t, 0.1);
    const base = surface === 'cobble' ? 55 : 70;
    this._engine.osc.frequency.setTargetAtTime(base + speed01 * (surface === 'cobble' ? 40 : 90) + (boosting ? 30 : 0), t, 0.1);
  }

  setRain(active, intensity = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._rain.gain.gain.setTargetAtTime(active ? 0.05 * intensity : 0, t, 0.5);
  }

  // ---------------------------------------------------------- one-shot SFX

  _env(gainNode, t0, attack, peak, decay) {
    const g = gainNode.gain;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + attack);
    g.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }

  _tone({ freq = 440, type = 'sine', dur = 0.2, vol = 0.3, slideTo = null, delay = 0, bus = null, attack = 0.005 }) {
    if (!this.ready) return;
    const c = this.ctx;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const g = c.createGain();
    this._env(g, t0, attack, vol, dur);
    osc.connect(g).connect(bus || this.sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + attack + 0.05);
  }

  _noiseBurst({ dur = 0.2, vol = 0.3, filterType = 'lowpass', freq = 1000, freqEnd = null, delay = 0, q = 1 }) {
    if (!this.ready) return;
    const c = this.ctx;
    const t0 = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this._noiseBuffer(Math.max(dur + 0.1, 0.3));
    const f = c.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(freq, t0);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    f.Q.value = q;
    const g = c.createGain();
    this._env(g, t0, 0.004, vol, dur);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t0);
    src.stop(t0 + dur + 0.1);
  }

  bell() { // bike bell: two bright dings
    this._tone({ freq: 2093, type: 'sine', dur: 0.09, vol: 0.22 });
    this._tone({ freq: 2637, type: 'sine', dur: 0.16, vol: 0.2, delay: 0.11 });
    this._tone({ freq: 2093, type: 'sine', dur: 0.2, vol: 0.12, delay: 0.24 });
  }

  tramBell() { // lower, distant ding-ding
    this._tone({ freq: 880, type: 'sine', dur: 0.18, vol: 0.18, slideTo: 860 });
    this._tone({ freq: 880, type: 'sine', dur: 0.25, vol: 0.14, delay: 0.22 });
  }

  horn() { // car horn: harsh square dyad
    this._tone({ freq: 392, type: 'square', dur: 0.28, vol: 0.07 });
    this._tone({ freq: 494, type: 'square', dur: 0.28, vol: 0.06 });
  }

  crash() {
    this._noiseBurst({ dur: 0.35, vol: 0.5, freq: 3000, freqEnd: 200 });
    this._tone({ freq: 120, type: 'sine', dur: 0.3, vol: 0.4, slideTo: 40 });
    this._noiseBurst({ dur: 0.12, vol: 0.3, filterType: 'highpass', freq: 4000, delay: 0.02 });
  }

  scrape() { // pothole / rail rattle
    this._noiseBurst({ dur: 0.18, vol: 0.22, freq: 2500, freqEnd: 900, q: 2 });
  }

  pickup() {
    this._tone({ freq: 1318, type: 'sine', dur: 0.07, vol: 0.2 });
    this._tone({ freq: 1760, type: 'sine', dur: 0.12, vol: 0.2, delay: 0.06 });
  }

  magnet() {
    this._tone({ freq: 1568, type: 'triangle', dur: 0.06, vol: 0.16 });
    this._tone({ freq: 2093, type: 'triangle', dur: 0.1, vol: 0.14, delay: 0.05 });
  }

  slivovica() { // fiery whoosh + burp-ish low blip
    this._noiseBurst({ dur: 0.4, vol: 0.18, filterType: 'bandpass', freq: 500, freqEnd: 3000, q: 1.5 });
    this._tone({ freq: 180, type: 'sawtooth', dur: 0.25, vol: 0.12, slideTo: 90, delay: 0.15 });
  }

  boost() {
    this._noiseBurst({ dur: 0.5, vol: 0.25, filterType: 'bandpass', freq: 300, freqEnd: 4000, q: 0.8 });
    this._tone({ freq: 220, type: 'sawtooth', dur: 0.4, vol: 0.1, slideTo: 880 });
  }

  hop() {
    this._tone({ freq: 300, type: 'sine', dur: 0.09, vol: 0.12, slideTo: 600 });
  }

  land() {
    this._noiseBurst({ dur: 0.08, vol: 0.15, freq: 800, freqEnd: 300 });
  }

  exhausted() { // heavy-legs descending sigh
    this._tone({ freq: 220, type: 'triangle', dur: 0.18, vol: 0.12, slideTo: 110 });
    this._tone({ freq: 165, type: 'triangle', dur: 0.28, vol: 0.10, slideTo: 82, delay: 0.16 });
    this._noiseBurst({ dur: 0.3, vol: 0.05, filterType: 'bandpass', freq: 600, freqEnd: 300, delay: 0.05 });
  }

  heartbeat() { // lub-dub, low and close
    this._tone({ freq: 58, type: 'sine', dur: 0.09, vol: 0.3, slideTo: 40 });
    this._tone({ freq: 52, type: 'sine', dur: 0.11, vol: 0.22, slideTo: 38, delay: 0.16 });
  }

  thunder() { // distant rumble with a crack
    this._noiseBurst({ dur: 0.25, vol: 0.35, filterType: 'highpass', freq: 1500, freqEnd: 400 });
    this._noiseBurst({ dur: 1.6, vol: 0.3, filterType: 'lowpass', freq: 240, freqEnd: 60, delay: 0.08 });
    this._tone({ freq: 42, type: 'sine', dur: 1.4, vol: 0.25, slideTo: 28, delay: 0.1 });
  }

  skid() { // tyre scrub under hard braking
    this._noiseBurst({ dur: 0.35, vol: 0.14, filterType: 'bandpass', freq: 2400, freqEnd: 700, q: 3 });
  }

  photoShutter() { // click + film advance whir
    this._noiseBurst({ dur: 0.03, vol: 0.3, filterType: 'highpass', freq: 3000 });
    this._tone({ freq: 1800, type: 'square', dur: 0.02, vol: 0.08 });
    this._noiseBurst({ dur: 0.18, vol: 0.08, filterType: 'bandpass', freq: 900, freqEnd: 1400, delay: 0.06, q: 2 });
  }

  achievement() { // bright 5-note trophy fanfare
    const notes = [523, 659, 784, 1047, 1319];
    notes.forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.16, vol: 0.15, delay: i * 0.08 }));
    this._tone({ freq: 2093, type: 'sine', dur: 0.4, vol: 0.08, delay: 0.42 });
  }

  chain(n) { // rising blip per chain link
    const f = 440 * Math.pow(2, Math.min(n, 10) / 12);
    this._tone({ freq: f, type: 'triangle', dur: 0.07, vol: 0.1, slideTo: f * 1.25 });
  }

  nearMiss(combo) {
    const f = 600 + Math.min(combo, 8) * 90;
    this._tone({ freq: f, type: 'triangle', dur: 0.06, vol: 0.1, slideTo: f * 1.5 });
  }

  uiClick() {
    this._tone({ freq: 1200, type: 'sine', dur: 0.04, vol: 0.08 });
  }

  uiConfirm() {
    this._tone({ freq: 880, type: 'sine', dur: 0.07, vol: 0.12 });
    this._tone({ freq: 1320, type: 'sine', dur: 0.12, vol: 0.12, delay: 0.07 });
  }

  unlock() { // little fanfare
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.14, vol: 0.16, delay: i * 0.09 }));
  }

  gameOver() {
    const notes = [392, 330, 262, 196];
    notes.forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.25, vol: 0.18, delay: i * 0.18 }));
  }

  districtFanfare() {
    const notes = [523, 523, 659, 784];
    notes.forEach((f, i) => this._tone({ freq: f, type: 'square', dur: 0.1, vol: 0.06, delay: i * 0.08 }));
  }

  // ---------------------------------------------------------- music sequencer

  /**
   * Simple step sequencer. Menu: slow pad + fujara-ish pentatonic lead.
   * Ride: bass pulse + hats + arp; layers fade in with intensity.
   */
  setMusic(mode) {
    if (this._musicMode === mode) return;
    this._musicMode = mode;
    this._musicStep = 0;
    if (mode === 'none') {
      if (this._musicTimer) { clearInterval(this._musicTimer); this._musicTimer = null; }
      return;
    }
    if (!this.ready) return;
    if (this._musicTimer) clearInterval(this._musicTimer);
    this._nextNoteTime = this.ctx.currentTime + 0.1;
    this._tempo = mode === 'menu' ? 76 : 112;
    this._musicTimer = setInterval(() => this._scheduleMusic(), 40);
  }

  setIntensity(v) {
    const i = clamp(v, 0, 1);
    this.intensity = i;
    this._intensity = i; // existing ride-mode dynamics read _intensity
    // No context yet: the value is stored and applied when init() builds the stems.
    if (!this.ctx || !this._layerGains) return;
    const t = this.ctx.currentTime;
    const lg = layerGains(i);
    this._layerGains.kick.gain.setTargetAtTime(lg.kick, t, 0.25);
    this._layerGains.hat.gain.setTargetAtTime(lg.hat, t, 0.25);
    this._layerGains.arp.gain.setTargetAtTime(lg.arp, t, 0.25);
  }

  // ---- per-district music themes & ambient layers ----

  static THEMES = {
    'old-town':    { semis: 0,  tempo: 112, wave: 'square' },   // A minor pentatonic — quirky old town
    'embankment':  { semis: 5,  tempo: 100, wave: 'triangle' }, // D minor — flowing riverside
    'petrzalka':   { semis: 7,  tempo: 124, wave: 'sawtooth' }, // E — driving paneláky pulse
    'castle-hill': { semis: 3,  tempo: 96,  wave: 'square' },   // C minor — epic climb
    'devin':       { semis: 10, tempo: 108, wave: 'triangle' }, // G major — warm sunset run
  };

  setDistrictTheme(districtId) {
    const t = AudioEngine.THEMES[districtId] || AudioEngine.THEMES['old-town'];
    this._theme = t;
    if (this._musicMode === 'ride') this._tempo = t.tempo;
  }

  setAmbient(type) { this._ambient = type; }

  _ambientOneShot(t0) {
    const r = Math.random();
    if (this._ambient === 'birds') {
      // 1–3 quick high chirps
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const f = 2200 + Math.random() * 1400;
        this._musicTone(f, t0 + i * 0.08, 0.05, 0.018, 'sine');
        this._musicTone(f * 1.3, t0 + i * 0.08 + 0.03, 0.04, 0.012, 'sine');
      }
    } else if (this._ambient === 'crowd') {
      // murmur + occasional voice-like blip
      this._musicNoise(t0, 0.5, 0.008, 400);
      if (r < 0.3) this._musicTone(280 + Math.random() * 220, t0, 0.12, 0.012, 'triangle', null, 900);
    } else if (this._ambient === 'river') {
      this._musicNoise(t0, 1.4, 0.009, 180);
    }
  }

  _scheduleMusic() {
    if (!this.ready || this._musicMode === 'none') return;
    const c = this.ctx;
    const stepDur = 60 / this._tempo / 2; // eighth notes
    while (this._nextNoteTime < c.currentTime + 0.15) {
      this._playStep(this._musicStep, this._nextNoteTime, stepDur);
      this._nextNoteTime += stepDur;
      this._musicStep = (this._musicStep + 1) % 32;
    }
  }

  _musicTone(freq, t0, dur, vol, type = 'triangle', bus = null, filterFreq = null, slideTo = null) {
    const c = this.ctx;
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    if (slideTo) {
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(slideTo, 0.0001), t0 + dur);
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = osc;
    if (filterFreq) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filterFreq;
      osc.connect(f);
      node = f;
    }
    node.connect(g).connect(bus || this.musicBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  _musicNoise(t0, dur, vol, freq, bus = null) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this._noiseBuffer(0.2);
    const f = c.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(bus || this.musicBus);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  _playStep(step, t0, stepDur) {
    // A minor pentatonic-ish palette with a Slovak folk flavor (E minor pentatonic)
    const PENT = [164.81, 196.0, 220.0, 246.94, 293.66, 329.63, 392.0, 440.0, 493.88, 587.33];
    if (this._musicMode === 'menu') {
      // Slow pad every 8 steps + sparse fujara-like lead (sine + vibrato feel via detune)
      if (step % 8 === 0) {
        const chordRoot = [110, 130.81, 98, 146.83][(step / 8) % 4];
        this._musicTone(chordRoot, t0, stepDur * 8, 0.05, 'sine', null, 500);
        this._musicTone(chordRoot * 1.5, t0, stepDur * 8, 0.03, 'sine', null, 500);
        this._musicTone(chordRoot * 2, t0, stepDur * 8, 0.025, 'triangle', null, 700);
      }
      if (step % 4 === 2 && Math.random() < 0.7) {
        const f = PENT[Math.floor(Math.random() * PENT.length)] * 2;
        this._musicTone(f, t0, stepDur * 2.5, 0.045, 'sine', null, 2400);
        this._musicTone(f * 1.003, t0, stepDur * 2.5, 0.02, 'sine', null, 2400); // shimmer detune
      }
      return;
    }

    // ---- ride mode ----
    const inten = this._intensity;
    const bar = Math.floor(step / 8) % 4;
    const theme = this._theme || AudioEngine.THEMES['old-town'];
    const tr = Math.pow(2, theme.semis / 12);
    const PENT_T = PENT.map((f) => f * tr); // transposed per district
    const BASS = [55, 55, 65.41, 49].map((f) => f * tr);
    // Bass pulse on every beat
    if (step % 2 === 0) {
      this._musicTone(BASS[bar], t0, stepDur * 1.6, 0.09 + inten * 0.05, 'sawtooth', null, 240 + inten * 400);
    }
    // Hats on offbeats, more with intensity
    if (step % 2 === 1 && inten > 0.15) {
      this._musicNoise(t0, 0.03, 0.015 + inten * 0.03, 6000);
    }
    // Kick-ish thump on 1 and 5
    if (step % 8 === 0 || step % 8 === 5) {
      this._musicTone(90 * tr, t0, 0.09, 0.12 + inten * 0.06, 'sine');
    }
    // Arp layer kicks in with intensity — waveform varies per district
    if (inten > 0.35 && step % 1 === 0) {
      const seq = [0, 2, 4, 2, 5, 4, 2, 0];
      const f = PENT_T[seq[step % 8] + (bar % 2) * 2] * 2;
      this._musicTone(f, t0, stepDur * 0.9, 0.02 + inten * 0.035, theme.wave, null, 1800 + inten * 2500);
    }
    // Lead sparkle at high intensity
    if (inten > 0.7 && step % 8 === 6) {
      const f = PENT_T[5 + Math.floor(Math.random() * 5)] * 2;
      this._musicTone(f, t0, stepDur * 2, 0.05, 'triangle', null, 3000);
    }
    // ---- adaptive intensity layers (vertical stem mixing) ----
    // Persistent stem gains (built on init) are crossfaded by setIntensity();
    // voices here are gated and scaled by the current gains, so intensity 0
    // leaves the mix identical to the base sequencer.
    const lg = layerGains(inten);
    const stems = this._layerGains;
    // Kick stem: sine pitch-drop 150 -> 50 Hz over 0.12 s on every beat
    if (lg.kick > 0.01 && step % 2 === 0) {
      this._musicTone(150, t0, 0.12, LAYER_VOL.kick * lg.kick * 0.5, 'sine', stems ? stems.kick : null, null, 50);
    }
    // Hat stem: 0.03 s noise burst on offbeats
    if (lg.hat > 0.01 && step % 2 === 1) {
      this._musicNoise(t0, 0.03, LAYER_VOL.hat * lg.hat * 0.5, 6000, stems ? stems.hat : null);
    }
    // Arp stem: quiet square blip on a theme-pentatonic note one octave up,
    // every 2 steps
    if (lg.arp > 0.01 && step % 2 === 0) {
      const arpSeq = [0, 2, 4, 2, 5, 4, 2, 0];
      const f = PENT_T[arpSeq[Math.floor(step / 2) % arpSeq.length]] * 2;
      this._musicTone(f, t0, 0.08, LAYER_VOL.arp * lg.arp * 0.5, 'square', stems ? stems.arp : null, 2500);
    }
    // Ambient layer (birds / crowd / river)
    if (this._ambient && Math.random() < 0.05) this._ambientOneShot(t0);
  }

  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  unsuspend() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
}
