// Scoring, combo multiplier, trick chains and run statistics.
// Pure logic — node-testable.

import { clamp } from '../core/utils.js';
import { UNITS_PER_M } from '../render/road.js';

export const COMBO_WINDOW = 3.0;  // seconds to keep the combo alive
export const CHAIN_WINDOW = 2.5;  // seconds to keep a trick chain alive

export class Scoring {
  constructor() { this.reset(); }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.multiplier = 1;
    this.comboT = 0;
    this.bestMultiplier = 1;
    this.nearMisses = 0;
    this.halusky = 0;
    this.magnets = 0;
    this.slivovica = 0;
    this.tricks = 0;
    this.districtBonuses = 0;
    this.popups = []; // { text, t, kind } for HUD floating text
    // trick chain (Tony-Hawk style): consecutive named tricks
    this.chain = 0;
    this.chainT = 0;
    this.chainNames = [];
    this.bestChain = 0;
  }

  /** Distance points — conditionsMult: night/fog/lap multipliers. */
  addDistance(speed, dt, conditionsMult = 1) {
    this.score += (speed / UNITS_PER_M) * dt * 0.6 * this.multiplier * conditionsMult;
  }

  _bumpCombo() {
    this.combo++;
    this.comboT = COMBO_WINDOW;
    this.multiplier = clamp(1 + Math.floor(this.combo / 2), 1, 8);
    this.bestMultiplier = Math.max(this.bestMultiplier, this.multiplier);
  }

  _popup(text, kind = 'points') {
    this.popups.push({ text, t: 1.2, kind });
    if (this.popups.length > 6) this.popups.shift();
  }

  /** Register a named trick in the chain. Returns the chain multiplier applied. */
  _chain(name) {
    this.chain++;
    this.chainT = CHAIN_WINDOW;
    this.chainNames.push(name);
    if (this.chainNames.length > 4) this.chainNames.shift();
    this.bestChain = Math.max(this.bestChain, this.chain);
    return this.chainMultiplier;
  }

  /** 1.0 at chain 0-1, +25% per additional linked trick, capped at 2.5x. */
  get chainMultiplier() {
    if (this.chain <= 1) return 1;
    return Math.min(1 + (this.chain - 1) * 0.25, 2.5);
  }

  nearMiss(conditionsMult = 1) {
    this._bumpCombo();
    this.nearMisses++;
    const chainMult = this._chain('Close Call');
    const pts = 40 * this.multiplier * chainMult * conditionsMult;
    this.score += pts;
    this._chainPopup('Close Call!', pts);
    return pts;
  }

  pickup(kind, conditionsMult = 1) {
    this._bumpCombo();
    let pts = 0;
    let label = '';
    if (kind === 'halusky') { this.halusky++; pts = 25; label = 'Dobrú chuť!'; }
    else if (kind === 'magnet') { this.magnets++; pts = 40; label = 'Magnet!'; }
    else if (kind === 'slivovica') { this.slivovica++; pts = 30; label = 'Slivovica!'; }
    pts *= this.multiplier * conditionsMult;
    this.score += pts;
    this._popup(`${label} +${Math.round(pts)}`, kind);
    return pts;
  }

  /**
   * Named trick — links into the chain.
   * @param {string} label popup name ('Manual!', 'Air!'…)
   * @param {number} basePts
   * @param {number} conditionsMult
   * @param {string} [chainName] name used in the chain display (defaults to label)
   */
  trick(label, basePts, conditionsMult = 1, chainName = null) {
    this.tricks++;
    const chainMult = this._chain(chainName || label.replace(/[!!]/g, ''));
    const pts = basePts * this.multiplier * chainMult * conditionsMult;
    this.score += pts;
    this._chainPopup(label, pts);
    return pts;
  }

  _chainPopup(label, pts) {
    if (this.chain >= 2) {
      this._popup(`${this.chain}x ${this.chainNames.join(' → ')}  +${Math.round(pts)}`, 'chain');
    } else {
      this._popup(`${label} +${Math.round(pts)}`, 'trick');
    }
  }

  districtBonus(name, basePts = 250) {
    this.districtBonuses++;
    const pts = basePts * this.multiplier;
    this.score += pts;
    this._popup(`${name} +${Math.round(pts)}`, 'district');
    return pts;
  }

  /** Break the chain (crash). */
  breakChain() {
    this.chain = 0;
    this.chainT = 0;
    this.chainNames = [];
  }

  update(dt) {
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) {
        this.combo = 0;
        this.multiplier = 1;
      }
    }
    if (this.chainT > 0) {
      this.chainT -= dt;
      if (this.chainT <= 0) this.breakChain();
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].t -= dt;
      if (this.popups[i].t <= 0) this.popups.splice(i, 1);
    }
  }

  /** combo bar fill 0..1 for the HUD */
  get comboFill() { return clamp(this.comboT / COMBO_WINDOW, 0, 1); }
  get chainFill() { return clamp(this.chainT / CHAIN_WINDOW, 0, 1); }
}
